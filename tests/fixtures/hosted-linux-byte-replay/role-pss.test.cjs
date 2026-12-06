'use strict';
const test=require('node:test'), a=require('node:assert/strict');
const {checkpointByRole:sample,compareRoleCheckpoints:compare}=require('./role-pss.cjs');
const src=[
  {pid:20,start:'53',creationTime:1,primary:true,role:'main',rssBytes:225,pssBytes:125},
  {pid:22,start:'57',creationTime:2,primary:true,role:'renderer',rssBytes:200,pssBytes:110},
  {pid:24,start:'60',creationTime:3,primary:false,role:'gpu',rssBytes:150,pssBytes:70},
  {pid:25,start:'62',creationTime:4,primary:false,role:'renderer',rssBytes:153,pssBytes:69}
];
const baseline=sample(src), changed=src.map(x=>({...x,pssBytes:x.pssBytes+10}));
const modify=(i,props)=>changed.map((r,j)=>i===j?{...r,...props}:r);
test('classifies only the active renderer and preserves role sums',()=>{
  const {roles}=compare(baseline,sample([...changed].reverse()));
  a.deepEqual(Object.values(roles).map(r=>r.pssDeltaBytes),[10,10,20]);
  a.equal(roles.helpers.afterProcesses,2);
  a.equal(Object.values(roles).reduce((sum,x)=>sum+x.afterPssBytes,0),414);
});
test('retains unknown values and refuses to compare a replaced helper',()=>{
  const missing=compare(baseline,sample(modify(2,{pssBytes:null})));
  a.equal(missing.roles.helpers.afterPssObserved,1);
  a.equal(missing.roles.helpers.pssDeltaBytes,null);
  a.equal(missing.roles.helpers.stable,true);
  const churn=compare(baseline,sample(modify(2,{start:'93'})));
  a.equal(churn.roles.helpers.stable,false);
  a.equal(churn.roles.helpers.pssDeltaBytes,null);
  a.doesNotMatch(JSON.stringify(churn),/identities|"pid"|creationTime/);
});
test('refuses duplicates, primary churn, invalid role and numeric overflow',()=>{
  a.throws(()=>sample([...changed,changed[0]]));
  a.throws(()=>compare(baseline,sample(modify(1,{start:'93'}))));
  a.throws(()=>sample(modify(0,{primary:false})));
  a.throws(()=>sample(modify(3,{role:'unknown'})));
  a.throws(()=>sample(modify(2,{pssBytes:Number.MAX_SAFE_INTEGER})));
  a.equal(compare(sample(src.slice(0,2)),sample(changed.slice(0,2))).roles.helpers.pssDeltaBytes,null);
});
