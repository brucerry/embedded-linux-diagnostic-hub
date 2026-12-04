'use strict';
const a=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const IDLE_MS=10000, CYCLES=3;
const sleep=ms=>new Promise(res=>setTimeout(res,ms));

function validateSamples(rows) {
    a.deepEqual(rows.map(r=>r.ordinal),[0,1,2,3]);
    for(const r of rows) {
        a.ok(Number.isSafeInteger(r.idleMs)&&r.idleMs>=IDLE_MS&&r.idleMs<=IDLE_MS+5000);
        for(const n of [r.sharedCount,r.osOnlyCount,r.appOnlyCount]) a.ok(Number.isSafeInteger(n)&&n>=0&&n<=64);
        a.ok(r.sharedCount>=2&&r.sharedCount+r.osOnlyCount<=64&&r.sharedCount+r.appOnlyCount<=64);
        for(const n of [r.sharedRssBytes,r.osOnlyRssBytes,r.rootedTreeRssBytes])
            a.ok(Number.isSafeInteger(n)&&n>=0&&n%1024===0);
        a.ok(r.sharedRssBytes>0&&(r.osOnlyCount===0?r.osOnlyRssBytes===0:r.osOnlyRssBytes>0));
        a.equal(r.rootedTreeRssBytes,r.sharedRssBytes+r.osOnlyRssBytes);
    }
    return rows;
}

async function runSettledRecovery(h, clock=()=>performance.now(), idle=sleep) {
    const before=await h.identity();
    a.ok(Array.isArray(before)&&before.length===2&&new Set(before.map(x=>x.pid)).size===2);
    for(const x of before) {a.ok(Number.isSafeInteger(x.pid)&&x.pid>1);a.match(x.start,/^[1-9][0-9]*$/);}
    const rows=[], seen=new Set();
    for(let ordinal=0;ordinal<=CYCLES;ordinal++){
        if(ordinal) {
            const {captureId,priorExportUnchanged,refusedWithNoPartialFile,journalRestored,retryVerified,captureDeleted}
                =await h.cycle(ordinal);
            a.match(captureId,/^[a-zA-Z0-9_-]{1,128}$/);
            a.ok(!seen.has(captureId));seen.add(captureId);
            for(const ok of [priorExportUnchanged,refusedWithNoPartialFile,journalRestored,retryVerified,captureDeleted])
                a.equal(ok,true);
        }
        await h.quiescent();
        const t=clock();
        await idle(IDLE_MS);
        const idleMs=Math.floor(clock()-t);
        a.deepEqual(await h.identity(),before);
        const {rss,sharedCount,appOnlyCount,osOnlyCount}=await h.measure();
        a.deepEqual(await h.identity(),before);
        rows.push({ordinal,idleMs,sharedCount,appOnlyCount,osOnlyCount,
            sharedRssBytes:rss.sharedRssBytes,osOnlyRssBytes:rss.osOnlyRssBytes,rootedTreeRssBytes:rss.rootedTreeRssBytes});
    }
    return {kind:'packaged-settled-export-recovery',rows:validateSamples(rows),sameMainAndRenderer:true,
        sharedPagesMayBeCountedMoreThanOnce:true,reviewedLimitsApplied:false,
        transientProcessesFullyObserved:false,fullMemoryQualification:false};
}

module.exports={runSettledRecovery,validateSamples,IDLE_MS};
