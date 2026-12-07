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
