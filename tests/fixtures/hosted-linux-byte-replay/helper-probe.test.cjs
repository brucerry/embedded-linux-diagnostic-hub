'use strict';
const a=require('node:assert/strict'),test=require('node:test');
const {observeHelpers}=require('./helper-probe.cjs');
const select={main:10,renderer:20};
const rows=[{pid:10,type:'Browser'},{pid:20,type:'Tab'},{pid:30,type:'GPU'},
    {pid:40,type:'Utility'},{pid:50,type:'future-type'}].map(r=>({...r,creationTime:1700000000000+r.pid}));
const sample=(pid,pin)=>({start:pin??String(pid),rssBytes:pid*4096});
test('keeps unknown reported helpers and does not claim complete descendant coverage',async()=>{
    const r=await observeHelpers(async()=>[...rows].reverse(),select,sample);
    a.deepEqual(r.sampled.map(x=>x.role),['main','renderer','gpu','utility','unclassified']);
    a.equal(r.allDescendantsVerified,false);
    a.equal(r.fullMemoryQualification,false);
});
test('rejects a missing primary, duplicate PID, changing role, reuse and missing RSS',async()=>{
    await a.rejects(observeHelpers(async()=>rows.filter(x=>x.pid!==20),select,sample));
    await a.rejects(observeHelpers(async()=>[...rows,rows[0]],select,sample));
    let reads=0;
    await a.rejects(observeHelpers(async()=>++reads===1?rows:rows.map(r=>r.pid===30?{...r,type:'Utility'}:r),select,sample));
    reads=0;
    await a.rejects(observeHelpers(async()=>++reads===1?rows:rows.map(r=>r.pid===30?{...r,creationTime:r.creationTime+1}:r),select,sample));
    await a.rejects(observeHelpers(async()=>rows,select,(pid,pin)=>sample(pid,pin?'999':undefined)));
    await a.rejects(observeHelpers(async()=>rows,select,pid=>({start:String(pid),rssBytes:0})));
});
