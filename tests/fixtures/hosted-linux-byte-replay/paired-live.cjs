'use strict';
const a=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {performance}=require('node:perf_hooks');
const cycles=6,idleMs=20000,slotMs=45000,sampleBytes=1048576,toleranceMs=2500;
const now=()=>performance.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const checkWindow=(actual,target)=>a.ok(Number.isInteger(actual)&&actual>=target&&actual<=target+toleranceMs,`Invalid observation interval: ${actual} ms for ${target} ms`);
async function waitUntil(deadline,clock,wait) {
    while(clock()<deadline) await wait(Math.max(1,Math.ceil(deadline-clock())));
}
async function runArm(arm,h,clock=now,wait=sleep) {
    a.ok(['export-recovery','native-save-cancel','native-save-csv','native-save-markdown','successful-save-control'].includes(arm));
    const before=await h.identity();
    a.equal(before.length,2);a.notEqual(before[0].pid,before[1].pid);
    const rows=[],seen=new Set();
    for(let ordinal=0;ordinal<=cycles;ordinal++){
        const t=clock();
        if(ordinal){
            const r=await h.cycle(ordinal);
            a.match(r.captureId,/^[a-zA-Z0-9_-]{1,128}$/);
            a.ok(!seen.has(r.captureId));seen.add(r.captureId);
            a.equal(r.sampleBytes,sampleBytes);
            a.equal(r.dialogInvocations,3);
            if(arm==='native-save-markdown') a.equal(r.format,'markdown');
            if(arm==='native-save-csv') a.equal(r.format,'csv');
            const keys=arm==='export-recovery'?
                ['captureDeleted','priorExportUnchanged','refusedWithNoPartialFile','journalRestored','retryVerified']:
                arm==='native-save-cancel'?
                    ['captureDeleted','priorExportUnchanged','cancelAcknowledged','noCancelledOutput','retryVerified']:
                    ['captureDeleted','threeSavesVerified','priorExportUnchanged'];
            for(const k of keys) a.equal(r[k],true);
        }
        await h.quiescent();
        let elapsedSlotMs=0;
        if(ordinal){
            a.ok(clock()-t<=slotMs,'work and quiescence exceeded the matched slot');
            await waitUntil(t+slotMs,clock,wait);
            elapsedSlotMs=Math.floor(clock()-t);
            checkWindow(elapsedSlotMs,slotMs);
        }
        const idle=clock();
        await waitUntil(idle+idleMs,clock,wait);
        const elapsedIdleMs=Math.floor(clock()-idle);
        checkWindow(elapsedIdleMs,idleMs);
        a.deepEqual(await h.identity(),before);
        const {rss,pss,sharedCount,osOnlyCount,appOnlyCount}=await h.measure();
        a.ok(pss&&['observed','unavailable'].includes(pss.kind));
        a.equal(pss.count,sharedCount+osOnlyCount);
        const pssBytes=pss.totalPssBytes;
        if(pss.kind==='observed') a.ok(Number.isSafeInteger(pssBytes)&&pssBytes>0&&pssBytes%1024===0);
        else a.equal(pssBytes,null);
        a.deepEqual(await h.identity(),before);
        const settledExportDescriptors=h.ownerEvidence ? await h.ownerEvidence(before) : null;
        rows.push({ordinal,elapsedSlotMs,elapsedIdleMs,sharedCount,osOnlyCount,appOnlyCount,
            settledExportDescriptors,
            rootedRssBytes:rss.rootedTreeRssBytes,osOnlyRssBytes:rss.osOnlyRssBytes,rootedPssBytes:pssBytes});
    }
    return {arm,sessionNonce:randomBytes(16).toString('hex'),configuration:{cycles,idleMs,slotMs,sampleBytes},
        sameMainAndRenderer:true,rows};
}
module.exports={runArm,checkWindow,cycles,idleMs,slotMs,sampleBytes};
