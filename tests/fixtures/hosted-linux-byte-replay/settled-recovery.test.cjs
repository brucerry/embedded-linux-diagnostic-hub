'use strict';
const a=require('node:assert/strict'),test=require('node:test');
const {runSettledRecovery,IDLE_MS}=require('./settled-recovery.cjs');
function fixture(patch={}) {
    let time=0;const calls=[];
    const good={priorExportUnchanged:true,refusedWithNoPartialFile:true,journalRestored:true,retryVerified:true,captureDeleted:true};
    const h={identity:async()=>[{pid:22,start:'110'},{pid:23,start:'120'}],
        cycle:async n=>{calls.push('cycle'+n);return {captureId:'fixture'+n,...good,...patch};},
        quiescent:async()=>calls.push('quiescent'),
        measure:async()=>({rss:{sharedRssBytes:2048,osOnlyRssBytes:1024,rootedTreeRssBytes:3072},
            sharedCount:4,appOnlyCount:0,osOnlyCount:3})};
    return {h,calls,clock:()=>time,idle:async n=>{a.equal(n,IDLE_MS);time+=n;calls.push('idle');}};
}
test('tests three separate full recoveries with a matched baseline and three fixed idle windows',async()=>{
    const f=fixture();
    const r=await runSettledRecovery(f.h,f.clock,f.idle);
    a.deepEqual(f.calls,['quiescent','idle','cycle1','quiescent','idle','cycle2','quiescent','idle','cycle3','quiescent','idle']);
    a.deepEqual(r.rows.map(x=>x.ordinal),[0,1,2,3]);
    a.equal(r.fullMemoryQualification,false);
    a.ok(!JSON.stringify(r).includes('fixture'));
});
test('refuses duplicate captures, incomplete recovery, changed process generation and short idle',async()=>{
    for(const p of [{captureId:'duplicate'},{retryVerified:false}]){
        const f=fixture(p);await a.rejects(runSettledRecovery(f.h,f.clock,f.idle));
    }
    const f=fixture();let n=0;
    const old=f.h.identity;f.h.identity=async()=>++n===3?[{pid:22,start:'999'},{pid:23,start:'120'}]:old();
    await a.rejects(runSettledRecovery(f.h,f.clock,f.idle));
    const short=fixture();await a.rejects(runSettledRecovery(short.h,short.clock,async()=>{}));
});
