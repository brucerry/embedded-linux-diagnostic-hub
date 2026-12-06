'use strict';
const a=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const {setTimeout:sleep}=require('node:timers/promises');
const POLICY=Object.freeze({warmupMs:300_000,measureMs:1_800_000,minCycles:100,minSpacingMs:18_000,hardMs:4_200_000});
async function runTimedNative({cycle,checkpoint,now=()=>performance.now(),wait=sleep,workload='capture'}) {
    a.ok(['capture','link-only'].includes(workload));
    const p=POLICY;
    let previous=-Infinity;
    const clock=()=>{
        const n=now();a.ok(Number.isFinite(n)&&n>=previous,'nonmonotonic native diagnostic clock');
        previous=n;return n;
    };
    const began=clock(),stop=began+p.hardMs;
    const bounded=()=>{const n=clock();a.ok(n<stop,'native diagnostic exceeded budget');return n;};
    const execute=async(phase,ordinal)=>{
        const start=bounded();
        const r=await cycle({phase,ordinal});
        const evidence=workload==='capture'
            ? {retired:true,captureReadback:true,ownedRecordsCleared:true}
            : {retired:true,captureCatalogEmpty:true,transportLossObserved:true,distinctGenerations:true};
        a.deepEqual(r,evidence);
        const end=bounded();
        if(end-start<p.minSpacingMs) await wait(p.minSpacingMs-(end-start));
        bounded();
    };
    const cold=await checkpoint('cold');bounded();
    let warm=0;
    while(bounded()-began<p.warmupMs||warm===0) {
        a.ok(warm<32,'warm-up cycle bound');
        await execute('warmup',++warm);
    }
    const warmMs=clock()-began;
    const measuredBaseline=await checkpoint('measured-baseline');bounded();
    const start=clock();
    let completed=0;
    while(completed<p.minCycles||bounded()-start<p.measureMs){
        a.ok(completed<150,'measured cycle bound');
        await execute('measured',++completed);
    }
    const measuredMs=clock()-start;
    const final=await checkpoint('measured-final');bounded();
    a.ok(warmMs>=p.warmupMs&&measuredMs>=p.measureMs&&completed>=p.minCycles);
    return {kind:'native-ssh-memory-timing',warmupCycles:warm,warmupMs:warmMs,measuredMs,
        measuredCycles:completed,cold,measuredBaseline,final,fullMemoryQualification:false,reviewedLimitsApplied:false};
}
module.exports={runTimedNative,POLICY};
