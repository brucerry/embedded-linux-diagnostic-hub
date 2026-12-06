'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {startExportRecoveryMemory,acceptCheckpoints,stages}=require('./export-recovery-memory.cjs');
test('requires all seven ordered boundaries and preserves diagnostic-only scope',async()=>{
    let tick=0;
    const f=startExportRecoveryMemory([4,5],async()=>[4,5],
        (pid,pin)=>({start:pin??String(pid),rssBytes:4*1024**2+pid}),()=>tick+=10);
    for(const stage of stages) await f.checkpoint(stage);
    const r=f.finish();
    a.equal(r.rows.length,7);
    a.equal(r.reviewedLimitsApplied,false);
    a.equal(r.fullMemoryQualification,false);
    a.throws(()=>acceptCheckpoints(r.rows.slice(0,-1)));
    a.throws(()=>acceptCheckpoints(r.rows.map((row,i)=>i===3?{...row,main:0}:row)));
});
test('refuses a renderer change, PID reuse and out-of-order stage',async()=>{
    const make=(ids,read)=>startExportRecoveryMemory([4,5],async()=>ids,read??(pid=>({start:String(pid),rssBytes:4096})));
    await a.rejects(make([4,6]).checkpoint(stages[0]));
    await a.rejects(make([4,5],(pid,pin)=>({start:pin?'changed':String(pid),rssBytes:4096})).checkpoint(stages[0]));
    await a.rejects(make([4,5]).checkpoint(stages[2]));
});
