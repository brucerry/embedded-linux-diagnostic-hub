'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {runTimedSaves,plan}=require('./normal-save-timing.cjs');
test('separates six warmup and twenty measured checkpoints at fixed slots',async()=>{
 let now=0; const rows=[];
 const r=await runTimedSaves({clock:()=>now,wait:async ms=>{now+=ms;},
  cycle:async (i,phase,boundary)=>{now+=400;await boundary();rows.push([i,phase,now]);}});
 a.equal(r.warmupMs,180000);a.equal(r.measuredMs,600000);a.equal(rows.length,26);
 a.deepEqual(rows[5],[6,'warmup',180000]);a.deepEqual(rows.at(-1),[26,'measured',780000]);
 a.equal(plan.slotMs,30000);
});
test('an overrun cannot be silently skipped or backfilled',async()=>{
 let now=0;
 await a.rejects(runTimedSaves({clock:()=>now,wait:async ms=>{now+=ms;},
  cycle:async(i,phase,boundary)=>{now+=35001;await boundary();}}),/exceeded/);
});

const {runFirstWarmupSlot}=require('./normal-save-timing.cjs');
test('diagnostic exercises only the original first 30-second boundary without accepting early, late or stalled boundaries',async()=>{
  const once=async(delta,post=0)=>{
    let now=0,visits=0;
    try{
      return await runFirstWarmupSlot({clock:()=>now,wait:async ms=>{now+=ms+delta;},
        cycle:async(i,phase,boundary)=>{
          visits++;a.equal(i,1);a.equal(phase,'warmup');now=450.25;
          await boundary();now+=post;
        }});
    }finally{a.equal(visits,1);}
  };
  a.deepEqual(await once(0),{elapsedMs:30000,slotMs:30000});
  a.deepEqual(await once(-0.8),{elapsedMs:30000,slotMs:30000});
  let now=0,sleeps=0;
  await a.rejects(runFirstWarmupSlot({clock:()=>now,wait:async()=>{sleeps++;},
    cycle:async(i,phase,boundary)=>{now=450.25;await boundary();}}),{code:'save-clock-stalled'});
  a.equal(sleeps,16);
  await a.rejects(once(5001),{code:'save-clock-late'});
  await a.rejects(once(0,5001),/checkpoint exceeded/);
});
