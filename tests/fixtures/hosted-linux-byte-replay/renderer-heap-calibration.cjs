'use strict';
const a=require('node:assert/strict');
const LABELS=['connected-empty','storage-cleared-1','storage-cleared-3'];
const KEYS=['usedSize','totalSize','embedderHeapUsedSize','backingStorageSize'];
function validate(r,mode){
 a.equal(r.attachedAfter,false);
 a.equal(r.electron,'44.5.1');a.equal(r.chrome,'152.0.7977.130');
 a.equal(r.v8.split('-')[0],'15.2.124.28');
 if(mode==='quiet'){a.equal(r.heap,null);return null}
 a.equal(mode,'sparse');a.deepEqual(Object.keys(r.heap).sort(),KEYS.slice().sort());
 a.ok(KEYS.every(k=>Number.isSafeInteger(r.heap[k])&&r.heap[k]>=0));
 a.ok(r.heap.totalSize>0&&r.heap.usedSize<=r.heap.totalSize);
 return KEYS.map(k=>r.heap[k]);
}
async function observe(app,identity,mode){
 a.ok(['quiet','sparse'].includes(mode));
 const result=await app.evaluate(async({BrowserWindow},{mainPid,rendererPid,mode})=>{
  const windows=BrowserWindow.getAllWindows().filter(x=>!x.isDestroyed()&&x.webContents.getOSProcessId()===rendererPid);
  if(process.pid!==mainPid||windows.length!==1)throw Error('Unexpected owned renderer');
  const wc=windows[0].webContents, dbg=wc.debugger;
  if(dbg.isAttached())throw Error('Unexpected debugger owner');
  const versions={electron:process.versions.electron, chrome:process.versions.chrome, v8:process.versions.v8};
  if(versions.electron!=='44.5.1'||versions.chrome!=='152.0.7977.130'||versions.v8.split('-')[0]!=='15.2.124.28')throw Error('Unexpected packaged browser runtime');
  let heap=null;
  if(mode==='sparse'){
   let timer, owned=false;
   try{
    dbg.attach('1.3');owned=true;
    heap=await Promise.race([dbg.sendCommand('Runtime.getHeapUsage'),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Heap counter observation timed out')),2500);})]);
    if(wc.isDestroyed()||wc.getOSProcessId()!==rendererPid)throw Error('Renderer changed during observation');
   }finally{
    clearTimeout(timer);
    if(owned){if(!dbg.isAttached())throw Error('Debugger ownership lost');dbg.detach();}
   }
  }
  return {...versions,heap,attachedAfter:dbg.isAttached()};
 },{mainPid:identity.mainPid,rendererPid:identity.rendererPid,mode});
 return validate(result,mode);
}
module.exports={observe,validate,LABELS,KEYS};
