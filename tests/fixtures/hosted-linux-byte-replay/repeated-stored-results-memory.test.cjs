'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {summarize,schedule}=require('./repeated-stored-results-memory.cjs');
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
