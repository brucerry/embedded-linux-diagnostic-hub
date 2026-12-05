'use strict';
const t=require('node:test'),a=require('node:assert/strict'),{runNativeFamily,WARMUP_MS,MEASURED_MS,MIN_CYCLES}=require('./native-family-timing.cjs');
function lane(cost=12000,over={},roleSmoke=false,roleEarly=false){
    let n=20;
    const actions={
        identity:async()=>[{pid:20,start:'20'},{pid:30,start:'505'}],
        measure:async()=>({rss:{rootedTreeRssBytes:125*1024},pss:{kind:'observed',count:4,totalPssBytes:120*1024},
            sharedCount:3,appOnlyCount:0,osOnlyCount:1}),
        quiescent:async()=>{},
        cycle:async({ordinal})=>{n+=cost;return {ordinal,capturedBytes:1048576,outputsRetired:true,coverageCredit:false,fullMemoryQualification:false};},
        ...over,
    };
    return runNativeFamily(actions,{clock:()=>n,wait:async ms=>{n+=ms;},roleSmoke,roleEarly});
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

t('early profile matches 25 warmup and 40 measured cycles with three heap observations',async()=>{
    const picked=[];
    const r=await lane(12000,{heap:async()=>{picked.push(1);return {heapUsed:1};}},false,true);
    a.equal(r.kind,'packaged-native-export-role-early');
    a.equal(r.warmupCycles,25);a.equal(r.cycles,40);a.equal(r.measuredMs,480000);
    a.deepEqual(r.rows.map(x=>x.cycle),[0,10,20,30,40]);
    a.deepEqual(r.mainHeapSamples.map(x=>x.cycle),[0,20,40]);
    a.equal(picked.length,3);a.equal(r.fullMemoryQualification,false);
    const c=await lane(12000,{},false,true);
    a.equal(c.mainHeapSamples,undefined);
    a.equal(c.cycles,r.cycles);
});
