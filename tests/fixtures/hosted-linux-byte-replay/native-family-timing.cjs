'use strict';
const a=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const WARMUP_MS=300000,MEASURED_MS=1800000,MIN_CYCLES=100,MAX_MS=3000000;
const MIN_PACE_MS=12000,MAX_CYCLES=252,SAMPLE_EVERY=10;
const delay=ms=>new Promise(res=>setTimeout(res,ms));
function sampleValue(v){
    const {rss,pss,sharedCount,appOnlyCount,osOnlyCount}=v;
    a.ok([sharedCount,appOnlyCount,osOnlyCount].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=64));
    a.ok(sharedCount>=2&&sharedCount+osOnlyCount<=64);
    a.ok(Number.isSafeInteger(rss.rootedTreeRssBytes)&&rss.rootedTreeRssBytes>0&&rss.rootedTreeRssBytes%1024===0);
    a.ok(pss&&['observed','unavailable'].includes(pss.kind)&&pss.count===sharedCount+osOnlyCount);
    a.ok(pss.kind==='unavailable'?pss.totalPssBytes===null:
        Number.isSafeInteger(pss.totalPssBytes)&&pss.totalPssBytes>0&&pss.totalPssBytes%1024===0);
    return {rootedRssBytes:rss.rootedTreeRssBytes,rootedPssBytes:pss.totalPssBytes,sharedCount,appOnlyCount,osOnlyCount,pssByRole:pss.byRole??null};
}
async function runNativeFamily(h,{clock=()=>performance.now(),wait=delay,signal,roleSmoke=false,roleEarly=false}={}){
    a.equal(typeof roleSmoke,'boolean');
    a.equal(typeof roleEarly,'boolean');
    a.ok(!roleSmoke||!roleEarly);
    a.ok(h.heap===undefined||((roleSmoke||roleEarly)&&typeof h.heap==='function'));
    const start=clock();
    a.ok(Number.isFinite(start));
    let last=start,ordinal=0;
    const time=()=>{
        signal?.throwIfAborted();
        const now=clock();a.ok(Number.isFinite(now)&&now>=last,'monotonic clock required');
        a.ok(now-start<=MAX_MS,'native export workload deadline');
        last=now;return now;
    };
    const pids=await h.identity();
    a.equal(pids.length,2);a.notEqual(pids[0].pid,pids[1].pid);
    for(const p of pids)a.ok(Number.isInteger(p.pid)&&p.pid>1&&/^[1-9][0-9]*$/.test(p.start));
    const stable=async()=>{time();a.deepEqual(await h.identity(),pids);time();};
    const rows=[], heapRows=[];
    async function sample(cycle){
        await stable();
        const v=sampleValue(await h.measure());
        await stable();
        const recordedAt=Math.floor(time()-start);
        rows.push({cycle,tMs:recordedAt,...v});
        if(h.heap&&(cycle===0||(roleEarly ? cycle===20||cycle===40 : cycle===3))){
            const counters=await h.heap(pids);
            await stable();
            heapRows.push({cycle,pssAtMs:recordedAt,heapAtMs:Math.floor(time()-start),counters});
        }
    }
    async function one(){
        const before=time();
        await stable();
        a.ok(++ordinal<=MAX_CYCLES);
        const r=await h.cycle({ordinal,signal});
        a.equal(r.ordinal,ordinal);a.equal(r.capturedBytes,1048576);a.equal(r.outputsRetired,true);
        a.equal(r.coverageCredit,false);a.equal(r.fullMemoryQualification,false);
        await h.quiescent();
        await stable();
        for(let remaining=MIN_PACE_MS-(time()-before);remaining>0;remaining=MIN_PACE_MS-(time()-before))
            await wait(Math.max(1,Math.ceil(remaining)));
        await stable();
    }
    if(roleSmoke)await one();
    else if(roleEarly)while(ordinal<25)await one();
    else while(time()-start<WARMUP_MS)await one();
    const warmupMs=Math.floor(time()-start),warmupCycles=ordinal;
    const measuredStart=time();
    await sample(0);
    let cycles=0;
    while(roleSmoke ? cycles<3 : (roleEarly ? cycles<40 : (time()-measuredStart<MEASURED_MS||cycles<MIN_CYCLES))){
        await one();
        if(++cycles%SAMPLE_EVERY===0||roleSmoke)await sample(cycles);
    }
    if(rows.at(-1).cycle!==cycles)await sample(cycles);
    const measuredMs=Math.floor(time()-measuredStart);
    if(roleSmoke)a.ok(warmupCycles===1&&cycles===3&&warmupMs>=MIN_PACE_MS&&measuredMs>=3*MIN_PACE_MS);
    else if(roleEarly)a.ok(warmupCycles===25&&cycles===40&&warmupMs>=WARMUP_MS&&measuredMs>=480000);
    else a.ok(warmupMs>=WARMUP_MS&&measuredMs>=MEASURED_MS&&cycles>=MIN_CYCLES);
    return {kind:roleSmoke?'packaged-native-export-role-smoke':roleEarly?'packaged-native-export-role-early':'packaged-native-export-family-timing',warmupMs,warmupCycles,measuredMs,cycles,rows,
        ...(h.heap?{mainHeapSamples:heapRows}:{}),
        primaryIdentitiesStable:true,sandboxOwnership:'rooted-process-observation-only',
        reviewedLimitsApplied:false,allRequiredCases:false,fullMemoryQualification:false,coverageCredit:false};
}
module.exports={runNativeFamily,WARMUP_MS,MEASURED_MS,MIN_CYCLES,MAX_MS};
