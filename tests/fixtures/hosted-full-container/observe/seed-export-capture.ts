import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {NativeCaptureStore} from '../electron/capture-store';
import {CaptureWriter} from '../shared/capture-writer';

async function main() {
const profile=process.argv[2];
assert.ok(profile&&path.isAbsolute(profile)&&/^hub-export-profile\.[A-Za-z0-9]+$/.test(path.basename(profile)));
const st=await fs.lstat(profile);
assert.ok(st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid!()&&(st.mode&0o777)===0o700);
assert.deepEqual(await fs.readdir(profile),[]);
const store=await NativeCaptureStore.open(profile,{profileOwned:true});
const content=Buffer.from('fixture capture: bounded repeated report content\r\n'.repeat(4096));
const timestamp='2026-12-17T00:00:00.000Z';
let cid='';
try {
 const writer=await CaptureWriter.begin(store,{
   transport:'serial',receiveTimeSource:'local-client',runId:'isolated-export',stepId:'step-one',
   name:'Owned synthetic retained capture',command:'fixture-only',startedAt:timestamp,
 });
 for(let i=0;i<content.length;i+=4096) await writer.append(content.subarray(i,i+4096),timestamp,'serial');
 const sealed=await writer.finish('prompt-observed');
 cid=sealed.id;
 assert.match(cid,/^[a-f0-9-]{36}$/);
} finally {await store.close();}
assert.ok(cid);
const reopened=await NativeCaptureStore.open(profile,{profileOwned:true});
try {
 const rows=(await reopened.page()).records; assert.equal(rows.length,1); assert.equal(rows[0].id,cid);
} finally {await reopened.close();}
const journal=await fs.readFile(path.join(profile,'captures-v1',cid,'raw.jsonl'));
console.log(JSON.stringify({captureId:cid,rawSHA256:createHash('sha256').update(journal).digest('hex'),
    sourceBytes:content.length,nativeCaptureReopened:true,physicalSerial:false,releaseAcceptance:false}));
}
void main().catch(e=>{console.error(e);process.exitCode=1;});
