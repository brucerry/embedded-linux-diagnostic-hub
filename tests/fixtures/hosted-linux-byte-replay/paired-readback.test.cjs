const t=require('node:test'),a=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {crc32}=require('node:zlib');
const {verifyReadback}=require('./paired-readback.cjs');
const {next:command}=require('./rearm-capture.cjs');
const id='12345678-1234-4aaa-8bbb-123456789012', time='2026-12-06T11:07:28.000Z';
const record={id,sequence:1,schema:1,header:{command,transport:'ssh'},state:'complete',failure:null,pendingObservation:null,
 committedFrames:2,committedBytes:96,observedBytes:96,observations:2,firstReceivedAt:time,lastReceivedAt:time};
const result={completion:'exit',exitCode:0,truncated:false};
const frames=[[0,'stdout',64,65],[1,'stderr',32,66]].map(([observation,stream,totalBytes,value])=>{
 const bytes=Buffer.alloc(totalBytes,value);
 return {stream,observation,totalBytes,offset:0,receivedAt:time,bytes,crc32:crc32(bytes).toString(16).padStart(8,'0')};
});
t('IPC path reads only the pin, closes its handle, and keeps bytes exact',async()=>{
 const ops=[];
 global.window={diagnosticHub:{captureStorage:async x=>{
  ops.push(x.op);
  if(x.op==='read'){a.equal(x.id,id);return {ok:true,value:{handle:'fixture'}}}
  if(x.op==='pull')return {ok:true,value:{done:true,events:[{type:'metadata',capture:record},...frames.map(frame=>({type:'frame',frame}))]}};
  a.equal(x.op,'return');return {ok:true,value:null};
 }}};
 const page={evaluate:(fn,x)=>fn(x)};
 try{
  a.deepEqual(await verifyReadback(page,'/unused',command,{record,result},'ipc'),{completion:'exit',bytes:96});
  a.deepEqual(ops,['read','pull','return']);
  await a.rejects(verifyReadback(page,'/unused',command,{record:{...record,sequence:2},result},'ipc'));
  a.deepEqual(ops.slice(3),['read','pull','return']);
 }finally{delete global.window;}
});
t('external path never calls renderer and refuses a different pinned outcome',async()=>{
 const p=fs.mkdtempSync(path.join(__dirname,'fixture.'));
 try{
  const d=path.join(p,'captures-v1',id);fs.mkdirSync(d,{recursive:true,mode:0o700});
  const raw=frames.map(f=>JSON.stringify({...f,bytes:f.bytes.toString('base64')})).join('\n')+'\n';
  for(const [f,s] of [['raw.jsonl',raw],['meta.json',JSON.stringify({capture:record,offset:raw.length})],['result.json',JSON.stringify(result)]])
   fs.writeFileSync(path.join(d,f),s,{mode:0o600});
  const page={evaluate:()=>{throw Error('renderer used')}};
  a.deepEqual(await verifyReadback(page,p,command,{record,result},'external'),{completion:'exit',bytes:96});
  await a.rejects(verifyReadback(page,p,command,{record,result:{...result,truncated:true}},'external'),/deep-equal|equivalent|Expected values/);
 }finally{fs.rmSync(p,{recursive:true,force:true});}
});
