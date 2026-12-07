'use strict';
const a=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const {setTimeout:sleep}=require('node:timers/promises');
const plan=Object.freeze({slotMs:18000,warmupCycles:17,measuredCycles:100,completionSlackMs:5000});
async function runSlot({ordinal,label,target,cycle,clock,wait}){
    let bounded=false;
    await cycle(ordinal,label,async()=>{
        a.equal(bounded,false,'Duplicate slot boundary');
        for(let attempts=0;clock()<target;attempts++){
            a.ok(attempts<16,'Save clock stalled');
            await wait(Math.max(1,Math.ceil(target-clock())));
        }
        a.ok(clock()<=target+plan.completionSlackMs,'Save slot exceeded permitted jitter');
        bounded=true;
    });
    a.equal(bounded,true,'Missing slot boundary');
    a.ok(clock()<=target+plan.completionSlackMs,'Save checkpoint exceeded permitted jitter');
}
async function runFullDurationProbe({cycle,clock=()=>performance.now(),wait=sleep}){
    const start=clock();
    await runSlot({ordinal:1,label:'warmup',target:start+plan.slotMs,cycle,clock,wait});
    return {slotMs:plan.slotMs,elapsedMs:Math.floor(clock()-start)};
}
async function runFullDurationSaves({cycle,clock=()=>performance.now(),wait=sleep}){
    let ordinal=0;
    const phase=async(label,count)=>{
        const start=clock();
        a.ok(Number.isFinite(start)&&start>=0);
        for(let i=1;i<=count;i++){
            const target=start+i*plan.slotMs;
            await runSlot({ordinal:++ordinal,label,target,cycle,clock,wait});
        }
        return {start,end:clock()};
    };
    const w=await phase('warmup',plan.warmupCycles);
    const m=await phase('measured',plan.measuredCycles);
    a.ok(w.end-w.start>=300000&&w.end-w.start<=311000);
    a.ok(m.start>=w.end&&m.end-m.start>=1800000&&m.end-m.start<=1805000);
    a.ok(m.end-w.start<=2340000,'Did not reserve the final minute for cleanup');
    return {...plan,warmupMs:Math.floor(w.end-w.start),measuredMs:Math.floor(m.end-m.start),
        measurementWindow:{schemaVersion:1,clock:'process-performance-now/v1',
            warmupStartMs:w.start,warmupEndMs:w.end,measuredStartMs:m.start,measuredEndMs:m.end,
            completedCycles:plan.measuredCycles}};
}
module.exports={runFullDurationSaves,runFullDurationProbe,plan};
