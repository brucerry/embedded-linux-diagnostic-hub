'use strict';
const t=require('node:test'),a=require('node:assert/strict'),{runNativeFamily,WARMUP_MS,MEASURED_MS,MIN_CYCLES}=require('./native-family-timing.cjs');
function lane(cost=12000,over={},roleSmoke=false){
    let n=20;
    const actions={
        identity:async()=>[{pid:20,start:'20'},{pid:30,start:'505'}],
        measure:async()=>({rss:{rootedTreeRssBytes:125*1024},pss:{kind:'observed',count:4,totalPssBytes:120*1024},
            sharedCount:3,appOnlyCount:0,osOnlyCount:1}),
        quiescent:async()=>{},
        cycle:async({ordinal})=>{n+=cost;return {ordinal,capturedBytes:1048576,outputsRetired:true,coverageCredit:false,fullMemoryQualification:false};},
        ...over,
    };
    return runNativeFamily(actions,{clock:()=>n,wait:async ms=>{n+=ms;},roleSmoke});
}
t('fixed timing honors both measured duration and minimum cycles and never grants qualification',async()=>{
    for(const [cost,count] of [[12000,150],[19000,100]]) {
        const r=await lane(cost);
        a.ok(r.warmupMs>=WARMUP_MS&&r.measuredMs>=MEASURED_MS&&r.cycles>=MIN_CYCLES);
        a.equal(r.cycles,count);
        a.equal(r.rows[0].cycle,0);a.equal(r.rows.at(-1).cycle,count);
        a.equal(r.fullMemoryQualification,false);
    }
});
t('cannot emit a result for failed export cleanup, unstable process or exhausted deadline',async()=>{
    await a.rejects(lane(3100000),/deadline/);
    await a.rejects(lane(12000,{cycle:async({ordinal})=>({ordinal,capturedBytes:1048576,outputsRetired:false})}));
    let calls=0;
    await a.rejects(lane(12000,{identity:async()=>[{pid:20,start:'20'},{pid:30,start:++calls===1?'505':'506'}]}));
});

t('role smoke does one warmup and three measured cycles without qualification credit',async()=>{
    const r=await lane(12000,{},true);
    a.equal(r.kind,'packaged-native-export-role-smoke');
    a.equal(r.warmupCycles,1);a.equal(r.cycles,3);
    a.deepEqual(r.rows.map(x=>x.cycle),[0,1,2,3]);
    a.equal(r.measuredMs,36000);a.equal(r.coverageCredit,false);
});
