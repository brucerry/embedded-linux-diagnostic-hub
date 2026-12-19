import {open,realpath,lstat} from 'node:fs/promises';
import {constants} from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
export async function readOwnedOutput(root,name,limit) {
  assert(typeof name==='string'&&/^[a-z0-9][a-z0-9._-]{0,99}$/i.test(name));
  assert(Number.isSafeInteger(limit)&&limit>0&&limit<=128*1024*1024);
  assert(path.isAbsolute(root)&&await realpath(root)===root);
  const dir=await lstat(root);
  assert(dir.isDirectory()&&dir.uid===process.getuid()&&(dir.mode&0o077)===0);
  const out=path.join(root,name);
  const opened=await open(out,constants.O_NOFOLLOW|constants.O_RDONLY|constants.O_NONBLOCK);
  try {
    const valid=s=>s.isFile()&&s.nlink===1n&&s.uid===BigInt(process.getuid())&&s.size>0n&&s.size<=BigInt(limit);
    const before=await opened.stat({bigint:true});
    assert(valid(before));
    const bytes=Buffer.alloc(Number(before.size));
    for(let pos=0;pos<bytes.length;){
      const {bytesRead}=await opened.read(bytes,pos,bytes.length-pos,pos);
      assert(bytesRead>0);
      pos+=bytesRead;
    }
    const after=await opened.stat({bigint:true}), current=await lstat(out,{bigint:true});
    for(const observed of [after,current]){
      assert(valid(observed));
      for(const k of ['dev','ino','size','mtimeNs','ctimeNs']) assert(observed[k]===before[k]);
    }
    return bytes;
  } finally {await opened.close();}
}
