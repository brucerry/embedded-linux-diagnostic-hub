import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { base64Bytes, captureVerifier, storedCapture, validId } from '../../shared/capture-store';
const limit=8*1024*1024;
async function readStable(file:string,max:number,uid:number){
 const before=await lstat(file,{bigint:true});
 if(!before.isFile()||before.nlink!==1n||before.uid!==BigInt(uid)||before.size<1n||before.size>BigInt(max)||(before.mode&0o077n)!==0n)
    throw Error('Native witness file is not an owned private bounded regular file.');
 const handle=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 const same=(s:typeof before)=>s.dev===before.dev&&s.ino===before.ino&&s.uid===before.uid&&s.nlink===before.nlink&&s.size===before.size&&s.mtimeNs===before.mtimeNs&&s.ctimeNs===before.ctimeNs;
 try{
  if(!same(await handle.stat({bigint:true})))throw Error('Native witness file identity changed.');
  const bytes=Buffer.alloc(Number(before.size));let pos=0;
  while(pos<bytes.length){const r=await handle.read(bytes,pos,bytes.length-pos,pos);if(!r.bytesRead)throw Error('Native witness file shortened.');pos+=r.bytesRead;}
  if(!same(await handle.stat({bigint:true}))||!same(await lstat(file,{bigint:true})))throw Error('Native witness file changed.');
  return bytes;
 }finally{await handle.close();}
}
export async function observeNativeCapture(profile:string,id:string,sequence:number){
 const uid=process.getuid?.();
 if(typeof uid!=='number'||uid<1||resolve(profile)!==profile||await realpath(profile)!==profile)
    throw Error('Native capture witness requires an exact private profile.');
 validId(id);
 const root=join(profile,'captures-v1'),dir=join(root,id);
 for(const d of [profile,root,dir]){
  const s=await lstat(d);
  if(!s.isDirectory()||s.uid!==uid||(s.mode&0o077)!==0||await realpath(d)!==d)
   throw Error('Native capture witness path is not private and exact.');
 }
 const metaFile=join(dir,'meta.json');
 const rawMeta=await readStable(metaFile,32768,uid);
 const meta=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(rawMeta));
 const capture=storedCapture(meta.capture);
 if(capture.id!==id||capture.sequence!==sequence||capture.state!=='complete'||capture.header.transport!=='serial'||capture.committedBytes<1)
   throw Error('Native capture witness identity or committed state differs.');
 const journal=await readStable(join(dir,'raw.jsonl'),limit,uid);
 if(journal.length!==meta.offset||journal.at(-1)!==10||!rawMeta.equals(await readStable(metaFile,32768,uid)))
   throw Error('Native capture witness high-water marks differ.');
 const rows=new TextDecoder('utf-8',{fatal:true}).decode(journal).split('\n');rows.pop();
 if(rows.length!==capture.committedFrames)throw Error('Native capture frame count differs.');
 const verify=captureVerifier(capture),digest=createHash('sha256');let total=0;
 for(const line of rows){
  if(line.length>32768)throw Error('Native capture frame exceeded bound.');
  const row=JSON.parse(line), bytes=base64Bytes(row.bytes);
  if(row.stream!=='serial')throw Error('Native capture stream differs.');
  verify.append({...row,bytes});digest.update(bytes);total+=bytes.length;
 }
 verify.finish();
 return Object.freeze({id,sequence,bytes:total,sha256:digest.digest('hex')});
}
