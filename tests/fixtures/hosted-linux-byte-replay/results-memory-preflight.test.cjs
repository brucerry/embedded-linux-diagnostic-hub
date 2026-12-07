'use strict';
const a=require('node:assert/strict'),test=require('node:test');
const {startResultsMemory,phases}=require('./results-memory-preflight.cjs');
function fixture(){
 let mutate=false,t=0;
 const make=(pid,role,primary,pssBytes)=>({pid,role,primary,pssBytes,rssBytes:1024,start:String(pid),creationTime:10+pid});
 const monitor=startResultsMemory({snapshot:null,owners:{main:22,renderer:23},
    observe:async()=>({sampled:[make(22,'main',true,800),make(mutate?25:23,'renderer',true,700),make(24,'gpu',false,null)]}),
    sample:x=>x,clock:()=>++t});
 return {monitor,change(){mutate=true;}};
}
test('six ordered checkpoints retain RSS and withhold absent helper PSS',async()=>{
 const {monitor}=fixture();for(const phase of phases)await monitor.checkpoint(phase);
 const r=monitor.finish();a.equal(r.checkpoints.length,6);a.equal(r.checkpoints[4].roles.helpers.pssBytes,null);
 a.equal(r.comparison.roles.main.pssDeltaBytes,0);a.equal(r.comparison.roles.helpers.pssDeltaBytes,null);
 a.equal(r.fullMemoryQualification,false);a.equal(r.independentShutdownRequired,true);
});
test('changed renderer and partial/out-of-order receipts fail',async()=>{
 const f=fixture(); await a.rejects(f.monitor.checkpoint('held-write'),/Unexpected/);
 await f.monitor.checkpoint('before-save');f.change();
 await a.rejects(f.monitor.checkpoint('held-write'),/primary owner changed/);
 a.throws(()=>f.monitor.finish());
});
