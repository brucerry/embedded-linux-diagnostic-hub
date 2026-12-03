import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
const [s,out,source]=process.argv.slice(2);
const imp=p=>import(pathToFileURL(path.join(s,p)));
const {NativeCaptureStore}=await imp('electron/capture-store.ts');
const {CaptureWriter}=await imp('shared/capture-writer.ts');
const {CAPTURE_STORAGE}=await imp('shared/capture-store.ts');
assert.equal(CAPTURE_STORAGE.frameBytes,16384);assert.equal(CAPTURE_STORAGE.batchBytes,65536);
const profile=await fs.mkdtemp(path.join(os.tmpdir(),'serial-writer-bench.'));
const payload=33*1024**2, chunk=Buffer.alloc(16384,120), count=payload/chunk.length, suffix=Buffer.from('\r\nqualification# ');
const wanted=createHash('sha256');let store;
try {
 store=await NativeCaptureStore.open(profile,{profileOwned:true});
 const original=store.append.bind(store), widths={}, latencies=[];
 let frames=0,maxBatchCharged=0,maxBacklog=0;
 store.append=async(id,batch)=>{
  widths[batch.length]=(widths[batch.length]??0)+1;
  frames+=batch.length;
  const charge=batch.reduce((n,f)=>n+f.bytes.byteLength+256,0);
  assert.ok(charge<=CAPTURE_STORAGE.batchBytes);
  maxBatchCharged=Math.max(maxBatchCharged,charge);
  const t=performance.now();
  try{return await original(id,batch);}finally{latencies.push(performance.now()-t);}
 };
 const at=new Date().toISOString();
 const writer=await CaptureWriter.begin(store,{transport:'serial',receiveTimeSource:'local-client',
     runId:'fixture-run',stepId:'step-one',name:'Fixture command',command:'serial fixture',startedAt:at});
 const t=performance.now();
 for(let i=0;i<count;i++){
  await delay(1);
  await writer.append(chunk,at,'serial');
  maxBacklog=Math.max(maxBacklog,writer.backlogBytes);
  wanted.update(chunk);
 }
 await writer.append(suffix,at,'serial');wanted.update(suffix);
 const saved=await writer.finish('prompt-observed'), writeMs=performance.now()-t;
 assert.equal(saved.committedBytes,payload+suffix.length);
 assert.equal(writer.backlogBytes,0);await store.close();
 store=await NativeCaptureStore.open(profile,{profileOwned:true});
 let bytes=0,state;const actual=createHash('sha256');const reading=performance.now();
 for await(const item of store.read(saved.id)){
  if(item.type==='metadata')state=item.capture.state;
  if(item.type==='frame'){bytes+=item.frame.bytes.byteLength;actual.update(item.frame.bytes);}
 }
 const sha=actual.digest('hex');assert.equal(sha,wanted.digest('hex'));
 assert.equal(bytes,payload+suffix.length);assert.equal(state,'complete');
 assert.ok(latencies.length>=704);
 const result={source,payload,bytes,state,sha,frames,storeAppends:latencies.length,maxBatchCharged,maxBacklog,batchHistogram:widths,writeAndSealMs:writeMs,reopenReadMs:performance.now()-reading,scope:'exact writer and native storage component with paced synthetic serial data, no UI or hardware',officialSoakCredit:0};
 await fs.writeFile(path.join(out,'receipt.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify(result));
}finally{await store?.close();await fs.rm(profile,{recursive:true,force:true});}
