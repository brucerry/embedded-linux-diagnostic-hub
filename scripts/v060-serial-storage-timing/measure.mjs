import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
const [s,out,source]=process.argv.slice(2);
const imp=p=>import(pathToFileURL(path.join(s,p)));
const {NativeCaptureStore,saveCaptureExport}=await imp('electron/capture-store.ts');
const {streamCaptureJson}=await imp('shared/capture-export.ts');
const {CaptureWriter}=await imp('shared/capture-writer.ts');
const {CAPTURE_STORAGE}=await imp('shared/capture-store.ts');
assert.equal(CAPTURE_STORAGE.frameBytes,16384);assert.equal(CAPTURE_STORAGE.batchBytes,65536);
const profile=await fs.mkdtemp(path.join(os.tmpdir(),'serial-writer-bench.'));
const payload=33*1024**2, chunk=Buffer.alloc(16384,120), count=payload/chunk.length, suffix=Buffer.from('\r\nqualification# ');
const wanted=createHash('sha256');let store;
const cycleStart=performance.now();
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
 const readbackMs=performance.now()-reading;
 const destination=path.join(profile,'diagnostic-only.json');
 const exportStart=performance.now();
 await saveCaptureExport(destination,streamCaptureJson(store,saved.id));
 const file=await fs.stat(destination);
 assert.ok(file.isFile() && file.size<64*1024**2);
 const data=JSON.parse(await fs.readFile(destination,'utf8'));
 assert.equal(data.schemaVersion,3);assert.equal(data.capture.id,saved.id);
 assert.equal(data.captureComplete,true);assert.equal(data.verifiedCommittedBytes,bytes);
 const exported=createHash('sha256');let exportedBytes=0;
 for(const row of data.rawObservations){const b=Buffer.from(row.base64,'base64');exported.update(b);exportedBytes+=b.length;}
 assert.equal(data.rawObservations.length,frames);assert.equal(exportedBytes,bytes);
 assert.equal(exported.digest('hex'),sha);
 const exportMs=performance.now()-exportStart;
 const cleanupStart=performance.now();
 await store.delete(saved.id);
 await store.close();
 store=await NativeCaptureStore.open(profile,{profileOwned:true});
 assert.equal((await store.page()).records.length,0);
 await store.close();store=undefined;
 await fs.unlink(destination);
 const cleanupMs=performance.now()-cleanupStart;
 const completeCycleMs=performance.now()-cycleStart;
 const result={source,payload,bytes,state,sha,frames,storeAppends:latencies.length,maxBatchCharged,maxBacklog,batchHistogram:widths,writeAndSealMs:writeMs,reopenReadMs:readbackMs,exportMs,cleanupMs,completeCycleMs,exportMatches:true,cleanupVerified:true,scope:'paced serial storage component with native JSON save and reopen, no UI or hardware',officialSoakCredit:0};
 await fs.writeFile(path.join(out,'receipt.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify(result));
}finally{await store?.close();await fs.rm(profile,{recursive:true,force:true});}
