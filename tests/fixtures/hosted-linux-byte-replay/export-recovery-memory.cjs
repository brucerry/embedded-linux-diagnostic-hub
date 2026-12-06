'use strict';
const a=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const {procSample}=require('./memory-pilot.cjs');

const stages=['before-capture','prior-export-saved','damage-present','failure-settled',
    'journal-restored','retry-verified','capture-deleted'];
function acceptCheckpoints(rows) {
    a.deepEqual(rows.map(r=>r.stage),stages);
    a.equal(rows[0].elapsedMs,0);
    rows.forEach((r,i)=>{
        a.ok(Number.isSafeInteger(r.elapsedMs)&&r.elapsedMs>=0&&r.elapsedMs<=100000);
        if(i) a.ok(r.elapsedMs>=rows[i-1].elapsedMs);
        for(const role of ['main','renderer']) a.ok(Number.isSafeInteger(r[role])&&r[role]>0);
    });
    return {kind:'packaged-export-recovery-memory-checkpoints',rows,
        rssScope:'main-and-primary-renderer-only',sampling:'phase-boundary-checkpoints',
        reviewedLimitsApplied:false,fullMemoryQualification:false};
}
function startExportRecoveryMemory(owners,getLive,read=procSample,clock=()=>performance.now()) {
    a.ok(owners.length===2&&owners[0]!==owners[1]);
    const starts=owners.map(pid=>read(pid).start), rows=[];
    const base=clock();
    return {
        async checkpoint(stage) {
            a.equal(stage,stages[rows.length]);
            a.deepEqual(await getLive(),owners);
            const [main,renderer]=owners.map((pid,i)=>{
                const sample=read(pid,starts[i]);
                a.equal(sample.start,starts[i]);
                return sample.rssBytes;
            });
            rows.push({stage,elapsedMs:rows.length?Math.round(clock()-base):0,main,renderer});
        },
        finish:()=>acceptCheckpoints(rows.map(r=>({...r}))),
    };
}
module.exports={startExportRecoveryMemory,acceptCheckpoints,stages};
