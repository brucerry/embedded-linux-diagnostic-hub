import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const [source, root, lane]=process.argv.slice(2);
assert(lane==='hosted' || lane==='preflight');
const { NativeCaptureStore }=await import(pathToFileURL(path.join(source,'electron/capture-store.ts')).href);
const { CaptureWriter }=await import(pathToFileURL(path.join(source,'shared/capture-writer.ts')).href);
const block=16384,count=lane==='hosted'?2112:9;
const c=crypto.createCipheriv('aes-256-ctr',Buffer.alloc(32,42),Buffer.alloc(16,17));
const input=c.update(Buffer.alloc(block*count));c.final();
const expected=crypto.createHash('sha256').update(input).digest('hex');
if(lane==='hosted') assert.equal(expected,'f82018e6d93040db798d35eec910c860906f341e3b0de617f6f70bfd5a6bd0b7');
const stamp='2026-12-13T23:53:00.000Z';
await fs.mkdir(root,{mode:0o700});
const repo=await NativeCaptureStore.open(root,{profileOwned:true});
const start=performance.now();let opened=0,flushed=0,sealed=0,closed=0,id='';
try{
 const writer=await CaptureWriter.begin(repo,{transport:'ssh',receiveTimeSource:'gateway',runId:'runner-storage-probe',stepId:'one',name:'Fixture',command:'fixture',startedAt:stamp});
 id=writer.id;opened=performance.now();
 for(let i=0;i<input.length;i+=block) await writer.append(input.subarray(i,i+block),stamp,'stdout');
 await writer.flush();flushed=performance.now();
 const summary=await writer.finish('prompt-observed');sealed=performance.now();
 assert.equal(summary.committedBytes,input.length);
}finally{await repo.close();closed=performance.now();}
const fresh=await NativeCaptureStore.open(root,{profileOwned:true});
try{
 const reopened=performance.now(), hash=crypto.createHash('sha256');let frames=0,bytes=0;
 for await(const e of fresh.read(id)) if(e.type==='frame'){hash.update(e.frame.bytes);frames++;bytes+=e.frame.bytes.length;}
 const done=performance.now();assert.equal(bytes,input.length);assert.equal(frames,count);assert.equal(hash.digest('hex'),expected);
 const totalMs=done-start;
 console.log(JSON.stringify({lane,bytes,frames,expected,appendMs:flushed-opened,sealMs:sealed-flushed,closeAndReopenMs:reopened-sealed,readMs:done-reopened,totalMs,storageWithinCycleBudget:totalMs<19800,actualTransport:false,packagedApp:false,memoryQualification:false}));
}finally{await fresh.close();}
