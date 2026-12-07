'use strict';
const a=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const {setTimeout:sleep}=require('node:timers/promises');
const plan=Object.freeze({slotMs:30000,warmupCycles:6,measuredCycles:20,completionSlackMs:5000});
async function runTimedSaves({cycle,clock=()=>performance.now(),wait=sleep}){
    const {slotMs,warmupCycles,measuredCycles,completionSlackMs}=plan;
    let ordinal=0;
    const time=async (phase,count)=>{
        const started=clock();
        for(let i=1;i<=count;i++){
            const target=started+i*slotMs;
            await cycle(++ordinal,phase,async()=>{
                const remains=target-clock();
                if(remains>0)await wait(Math.ceil(remains));
                a.ok(clock()>=target,'Save sample preceded the slot boundary');
                a.ok(clock()<=target+completionSlackMs,'Save slot exceeded permitted jitter');
            });
            a.ok(clock()<=target+completionSlackMs,'Save checkpoint exceeded permitted jitter');
        }
        return Math.floor(clock()-started);
    };
    const warmupMs=await time('warmup',warmupCycles);
    const measuredMs=await time('measured',measuredCycles);
    a.ok(warmupMs>=warmupCycles*slotMs);
    a.ok(measuredMs>=measuredCycles*slotMs);
    return {...plan,warmupMs,measuredMs};
}
module.exports={plan,runTimedSaves};
