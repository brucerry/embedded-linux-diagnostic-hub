'use strict';
const test=require('node:test');
const a=require('node:assert/strict');
const {runFullDurationSaves}=require('./full-duration-save-timing.cjs');
test('keeps 17 warmup and 100 measured live work and sample slots separate despite early wakes',async()=>{
    let now=0,wakes=0;const rows=[];
    const out=await runFullDurationSaves({clock:()=>now,wait:async ms=>{now+=ms-(++wakes%2===1?0.7:0);},
        cycle:async(i,phase,boundary)=>{now+=430.1;await boundary();rows.push([i,phase,now]);now+=100;}});
    a.equal(rows.length,117);a.equal(out.warmupCycles,17);a.equal(out.measuredCycles,100);
    a.equal(out.measurementWindow.completedCycles,100);
    for(const [i,phase,sampled] of rows){
        const start=phase==='warmup'?out.measurementWindow.warmupStartMs:out.measurementWindow.measuredStartMs;
        a.ok(sampled>=start+(phase==='warmup'?i:i-17)*18000);
    }
});
test('rejects a stalled clock, omitted or repeated boundary, late work, and late sample',async()=>{
    const check=async(fn,waitImpl,reason)=>{
        let now=0;
        await a.rejects(runFullDurationSaves({clock:()=>now,wait:async ms=>{now+=waitImpl(ms);},
            cycle:(i,p,boundary)=>fn(boundary,n=>{now+=n;})}),reason);
    };
    await check(b=>b(),()=>0,/stalled/);
    await check(async()=>{},n=>n,/Missing/);
    await check(async b=>{await b();await b();},n=>n,/Duplicate/);
    await check(async (b,m)=>{m(23001);await b();},n=>n,/slot exceeded/);
    await check(async (b,m)=>{await b();m(5001);},n=>n,/checkpoint exceeded/);
});
