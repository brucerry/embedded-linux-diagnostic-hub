'use strict';
const a=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const {setTimeout:sleep}=require('node:timers/promises');
const plan=Object.freeze({slotMs:30000,warmupCycles:6,measuredCycles:20,completionSlackMs:5000});
async function runSlot(cycle,ordinal,phase,target,clock,wait){
    await cycle(ordinal,phase,async()=>{
        for(let sleeps=0;clock()<target;sleeps++){
            if(sleeps===16)throw Object.assign(Error('Save clock did not reach the slot boundary'),{code:'save-clock-stalled'});
            await wait(Math.max(1,Math.ceil(target-clock())));
        }
        if(clock()>target+plan.completionSlackMs)throw Object.assign(Error('Save slot exceeded permitted jitter'),{code:'save-clock-late'});
    });
    a.ok(clock()<=target+plan.completionSlackMs,'Save checkpoint exceeded permitted jitter');
}
async function runFirstWarmupSlot({cycle,clock=()=>performance.now(),wait=sleep}){
    const started=clock();
    await runSlot(cycle,1,'warmup',started+plan.slotMs,clock,wait);
    const elapsedMs=Math.floor(clock()-started);
    a.ok(elapsedMs>=plan.slotMs&&elapsedMs<=plan.slotMs+plan.completionSlackMs);
    return {elapsedMs,slotMs:plan.slotMs};
}
async function runTimedSaves({cycle,clock=()=>performance.now(),wait=sleep}){
    const {slotMs,warmupCycles,measuredCycles}=plan;
    let ordinal=0;
    const time=async (phase,count)=>{
        const started=clock();
        for(let i=1;i<=count;i++){
            const target=started+i*slotMs;
            await runSlot(cycle,++ordinal,phase,target,clock,wait);
        }
        return Math.floor(clock()-started);
    };
    const warmupMs=await time('warmup',warmupCycles);
    const measuredMs=await time('measured',measuredCycles);
    a.ok(warmupMs>=warmupCycles*slotMs);
    a.ok(measuredMs>=measuredCycles*slotMs);
    return {...plan,warmupMs,measuredMs};
}
module.exports={plan,runTimedSaves,runFirstWarmupSlot};
