'use strict';
const t=require('node:test'),a=require('node:assert/strict');
const {observe,validate}=require('./renderer-heap-calibration.cjs');
const chrome='152.0.7977.130',v8='15.2.124.28-electron.0',electron='44.5.1';
const heap={usedSize:50,totalSize:100,embedderHeapUsedSize:0,backingStorageSize:0};
const dom={documents:1,nodes:20,jsEventListeners:0};
t('bounds explicit counters without misreading zero as absent',()=>{
 a.deepEqual(validate({chrome,v8,electron,heap,dom,attachedAfter:false},'sparse'),[50,100,0,0,1,20,0]);
 for(const bad of [{heap:{...heap,totalSize:49}},{heap:{usedSize:1,totalSize:2}},{electron:'44.5.0'},{attachedAfter:true},{dom:{...dom,nodes:0}},{dom:{...dom,jsEventListeners:-1}},{dom:{...dom,extra:1}}])
  a.throws(()=>validate({chrome,v8,electron,heap,dom,attachedAfter:false,...bad},'sparse'));
});
function app({already=false,changed=false,error=false}={}){
 let attached=already,n=0;
 const ops=[], identity={mainPid:process.pid,rendererPid:12};
 const wc={getOSProcessId:()=>changed&&++n>1?13:12,isDestroyed:()=>false,debugger:{
   isAttached:()=>attached,
   attach:v=>{ops.push(v);attached=true},
   detach:()=>{ops.push('detach');attached=false},
   sendCommand:async m=>{ops.push(m);if(error&&m==='Memory.getDOMCounters')throw Error('Unsupported sample');return m==='Memory.getDOMCounters'?dom:heap}
 }};
 const driver={evaluate:async(fn,args)=>{
   const versions=Object.fromEntries(Object.entries({chrome,v8,electron}).map(([k])=>[k,Object.getOwnPropertyDescriptor(process.versions,k)]));
   for(const [k,value] of Object.entries({chrome,v8,electron}))Object.defineProperty(process.versions,k,{value,configurable:true});
   try{return await fn({BrowserWindow:{getAllWindows:()=>[{isDestroyed:()=>false,webContents:wc}]}},args)}
   finally{for(const [k,desc] of Object.entries(versions))if(desc)Object.defineProperty(process.versions,k,desc);else delete process.versions[k]}
 }};
 return {driver,ops,identity};
}
t('quiet never enables debugger; sparse uses only the two read-only commands and detaches',async()=>{
 const x=app();
 a.equal(await observe(x.driver,x.identity,'quiet'),null);a.deepEqual(x.ops,[]);
 a.deepEqual(await observe(x.driver,x.identity,'sparse'),[50,100,0,0,1,20,0]);a.deepEqual(x.ops,['1.3','Runtime.getHeapUsage','Memory.getDOMCounters','detach']);
});
t('does not detach another owner and retires on failed or replaced sample',async()=>{
 const x=app({already:true});await a.rejects(observe(x.driver,x.identity,'sparse'),/Unexpected debugger owner/);a.deepEqual(x.ops,[]);
 for(const opt of [{changed:true},{error:true}]){
  const y=app(opt);await a.rejects(observe(y.driver,y.identity,'sparse'));a.deepEqual(y.ops,['1.3','Runtime.getHeapUsage',...(opt.changed?[]:['Memory.getDOMCounters']),'detach']);
 }
});
