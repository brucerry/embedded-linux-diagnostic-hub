'use strict';
const t=require('node:test'),a=require('node:assert/strict'),{runTimedNative}=require('./timed-native-cycle.cjs');
const ok={retired:true,captureReadback:true,ownedRecordsCleared:true};
function fixture(ms){
    let now=0;const stages=[],calls=[];
    const spec={now:()=>now,wait:async ms=>{now+=ms;},checkpoint:async s=>{stages.push(s);return now;},
        cycle:async row=>{calls.push(row);now+=ms;return ok;}};
    return {spec,stages,calls};
}
t('100 measured cycles and over 30 minutes with exact warm-up separated',async()=>{
    const f=fixture(600);const r=await runTimedNative(f.spec);
    a.deepEqual(f.stages,['cold','measured-baseline','measured-final']);
    a.equal(r.warmupCycles,17);
    a.equal(r.measuredCycles,100);a.equal(r.measuredMs,1_800_000);
    a.equal(f.calls.filter(x=>x.phase==='warmup').length,17);
    a.equal(f.calls.filter(x=>x.phase==='measured')[0].ordinal,1);
});
t('slow cycles still require 100 and do not count warmup',async()=>{
    const f=fixture(25_000);const r=await runTimedNative(f.spec);a.equal(r.measuredCycles,100);
    a.equal(r.measuredMs,2_500_000);a.equal(r.warmupMs,300_000);
});
t('invalid evidence aborts without rerun',async()=>{
    const f=fixture(600);let calls=0;f.spec.cycle=async()=>{calls++;return {...ok,retired:false};};
    await a.rejects(runTimedNative(f.spec));a.equal(calls,1);
});
t('hard time budget cannot report success',async()=>{
    const f=fixture(80_000);await a.rejects(runTimedNative(f.spec),/exceeded budget/);
});
t('clock must not regress',async()=>{
    const f=fixture(600);let calls=0;f.spec.now=()=>100-calls++;
    await a.rejects(runTimedNative(f.spec),/nonmonotonic/);
});
