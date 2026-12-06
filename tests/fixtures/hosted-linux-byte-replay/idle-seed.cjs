'use strict';
const a=require('node:assert/strict');
const {auditCatalog}=require('./persistent-capture.cjs');
const {performance}=require('node:perf_hooks');
const {setTimeout:sleep}=require('node:timers/promises');
const LABELS=['idle-baseline','idle-window-1','idle-window-2'];
async function driveIdleSeed(io,mode,{now=()=>performance.now(),wait=sleep,minimumMs=3000}={}){
 a.ok(['visit','review'].includes(mode));a.ok(Number.isSafeInteger(minimumMs)&&minimumMs>=1500&&minimumMs<=5000);
 const token=await io.generation(), owner=await io.identity();a.match(token,/^.{1,128}$/);
 const identity=async()=>{a.equal(await io.generation(),token);a.deepEqual(await io.identity(),owner)};
 const idle=async()=>{await identity();a.deepEqual(await io.catalog(),[]);a.equal(await io.verifyPeer(1,false),true);};
 a.deepEqual(await io.catalog(),[]);a.equal(await io.verifyPeer(0,false),true);
 a.deepEqual(await io.run(),{completion:'exit',bytes:96});
 a.equal(await io.verifyPeer(1,false),true);
 const id=auditCatalog(await io.catalog(),new Set());
 a.equal(await io.deleteOne(id),true);await io.settle();await idle();
 const samples=[await io.sample(LABELS[0])],durations=[];
 for(const label of LABELS.slice(1)){
   const begin=now();
   if(mode==='visit')await io.visit();
   const dt=now()-begin;
   a.ok(Number.isFinite(dt)&&dt>=0&&dt<=minimumMs,'Idle visits exceeded fixed budget');
   await wait(Math.ceil(minimumMs-dt));
   const elapsed=now()-begin;
   a.ok(Number.isFinite(elapsed)&&elapsed>=minimumMs&&elapsed<=minimumMs+650,'Idle window duration mismatch');
   durations.push(Math.floor(elapsed));await idle();samples.push(await io.sample(label));
 }
 await io.disconnect();a.equal(await io.generation(),'');a.deepEqual(await io.identity(),owner);
 a.equal(await io.verifyPeer(1,true),true);
 return {connectionGenerations:1,completedCaptures:1,verifiedBytes:96,storageCleared:true,
  retired:true,samples,idleVisits:mode==='visit'?2:0,durations,noNewCaptures:true,fullMemoryQualification:false,reviewedLimitsApplied:false};
}
module.exports={driveIdleSeed,LABELS};
