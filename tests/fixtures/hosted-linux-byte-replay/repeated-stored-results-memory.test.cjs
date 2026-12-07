'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {summarize,schedule,timedMode,byMode,mixedMeasured}=require('./repeated-stored-results-memory.cjs');
function fixture(){
  return ['baseline',...schedule].map((mode,i)=>({mode,sample:Object.fromEntries(['main','renderer','helpers'].map(k=>
    [k,{identities:[k],processes:1,observed:1,pssBytes:8192+i*1024}]))}));
}
test('summarizes ordered adjacent-cycle deltas without treating missing memory as zero',()=>{
  const rows=fixture(); rows[2].sample.helpers.pssBytes=null;
  const result=summarize(rows);
  a.deepEqual(result.map(r=>r.mode),schedule);
  a.equal(result[0].pssDeltaBytes,3072);
  a.equal(result[1].pssDeltaBytes,null);a.equal(result[2].pssDeltaBytes,null);
  a.equal(result[3].roles.renderer,1024);
});
test('refuses changed primary or incomplete schedule',()=>{
  const rows=fixture();
  a.throws(()=>summarize(rows.slice(0,-1)));
  rows[4].sample.renderer.identities=['unexpected'];
  a.throws(()=>summarize(rows),/primary owner changed/);
});

test('mixed plan keeps six normal warmup and 8/6/6 measured order',()=>{
  for(let i=1;i<=6;i++)a.equal(timedMode('mixed',i,'warmup'),'normal');
  const modes=Array.from({length:20},(_,i)=>timedMode('mixed',i+7,'measured'));
  a.deepEqual(modes,mixedMeasured);
  const b=byMode(modes.map(()=>1),modes);
  a.deepEqual(Object.values(b).map(x=>x.cycles),[8,6,6]);
  a.throws(()=>timedMode('mixed',6,'measured'));
  a.throws(()=>timedMode('mixed',27,'measured'));
});
test('mode rollup never substitutes zero for an unobserved delta',()=>{
  const b=byMode([3,null,-1,4],['cancel','cancel','normal','enospc']);
  a.deepEqual(b.cancel,{cycles:2,comparables:1,pssDeltaBytes:null});
  a.equal(b.normal.pssDeltaBytes,-1);
  a.throws(()=>byMode([3],['unexpected']));
});
