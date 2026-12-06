'use strict';
const a=require('node:assert/strict'), test=require('node:test');
const {linkOnlyCycle}=require('./link-only-cycle.cjs');
const {runTimedNative}=require('./timed-native-cycle.cjs');
function fixture(mode) {
 let n=0,g='',checks=0,catalogs=0,reset=false;
 return {get wasReset(){return reset;},connect:async()=>{g=++n===1?'first':mode==='stale'?'first':'second';},
  drop:async()=>{if(mode!=='retained')g='';},disconnect:async()=>{g='';},
  generation:async()=>g,verifyPeer:async stage=>mode!=='peer'||stage!=='loss-retired',
  catalog:async()=>({ok:true,next:null,records:++catalogs===2&&mode==='capture'?[1]:[]}),
  identity:async()=>({main:'10@9',renderer:'11@12',mainNavigation:++checks>2&&mode==='navigation'?1:0}),
  reset:async()=>{reset=true;}};
}
test('matched link cycles observe two generations and empty capture catalog', async()=>{
  const f=fixture();const r=await linkOnlyCycle(f,[]);
  a.equal(f.wasReset,true);a.equal(r.captureCatalogEmpty,true);a.equal(r.captureReadback,false);
});
for(const m of ['stale','retained','peer','capture','navigation'])test('refuses '+m,async()=>{
  const f=fixture(m);await a.rejects(linkOnlyCycle(f,[]));a.equal(f.wasReset,false);
});
test('separate timing workload preserves strict capture and empty-catalog predicates',async()=>{
  const link={retired:true,captureCatalogEmpty:true,transportLossObserved:true,distinctGenerations:true};
  const cap={retired:true,captureReadback:true,ownedRecordsCleared:true};
  let clock=0;const timing={now:()=>clock,wait:ms=>{clock+=ms;},checkpoint:async label=>({label})};
  a.equal((await runTimedNative({...timing,cycle:async()=>link,workload:'link-only'})).measuredCycles,100);
  await a.rejects(runTimedNative({...timing,cycle:async()=>cap,workload:'link-only'}));
  await a.rejects(runTimedNative({...timing,cycle:async()=>link}));
});
