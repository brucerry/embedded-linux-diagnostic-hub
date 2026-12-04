'use strict';
const t=require('node:test'),a=require('node:assert/strict'),{runNativeFamily,WARMUP_MS,MEASURED_MS,MIN_CYCLES}=require('./native-family-timing.cjs');
function lane(cost=12000,over={}){
    let n=20;
    const actions={
        identity:async()=>[{pid:20,start:'20'},{pid:30,start:'505'}],
        measure:async()=>({rss:{rootedTreeRssBytes:125*1024},pss:{kind:'observed',count:4,totalPssBytes:120*1024},
            sharedCount:3,appOnlyCount:0,osOnlyCount:1}),
        quiescent:async()=>{},
        cycle:async({ordinal})=>{n+=cost;return {ordinal,capturedBytes:1048576,outputsRetired:true,coverageCredit:false,fullMemoryQualification:false};},
        ...over,
    };
    return runNativeFamily(actions,{clock:()=>n,wait:async ms=>{n+=ms;}});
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
