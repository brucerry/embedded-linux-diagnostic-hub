'use strict';
const a=require('node:assert/strict');
const {auditCatalog}=require('./persistent-capture.cjs');
const {performance}=require('node:perf_hooks');
const {setTimeout:sleep}=require('node:timers/promises');
const LABELS=['idle-baseline','idle-window-1','idle-window-2'];
async function parkUntil({now,wait,mark},begin,duration){
 const deadline=begin+duration, first=now();
 mark('idle-visit-budget');
 a.ok(Number.isFinite(first)&&first>=begin&&first<=deadline,'Idle visits exceeded fixed budget');
 let current=first;
 for(let n=0;n<5&&current<deadline;n++){
    mark('idle-wait');await wait(Math.ceil(deadline-current));
    const after=now();mark('idle-clock');a.ok(Number.isFinite(after)&&after>=current,'Idle clock regressed');
    current=after;
 }
 mark('idle-window-budget');a.ok(current>=deadline&&current<=deadline+650,'Idle window duration mismatch');
 return Math.floor(current-begin);
}
async function driveIdleSeed(io,mode,{now=()=>performance.now(),wait=sleep,minimumMs=3000,mark=()=>{}}={}){
 a.ok(['visit','review'].includes(mode));a.ok(Number.isSafeInteger(minimumMs)&&minimumMs>=1500&&minimumMs<=5000);
 const token=await io.generation(), owner=await io.identity();a.match(token,/^.{1,128}$/);
 const identity=async()=>{mark('idle-generation');a.equal(await io.generation(),token);mark('idle-renderer');a.deepEqual(await io.identity(),owner)};
 const idle=async()=>{await identity();mark('idle-catalog');a.deepEqual(await io.catalog(),[]);mark('idle-peer');a.equal(await io.verifyPeer(1,false),true);};
 a.deepEqual(await io.catalog(),[]);a.equal(await io.verifyPeer(0,false),true);
 a.deepEqual(await io.run(),{completion:'exit',bytes:96});
 a.equal(await io.verifyPeer(1,false),true);
 const id=auditCatalog(await io.catalog(),new Set());
 a.equal(await io.deleteOne(id),true);await io.settle();await idle();
 if(io.armProbe)await io.armProbe();
 mark('idle-before-sample');const samples=[await io.sample(LABELS[0])],durations=[];
 for(const label of LABELS.slice(1)){
   const begin=now();
   if(mode==='visit')await io.visit();
   durations.push(await parkUntil({now,wait,mark},begin,minimumMs));
   await idle();mark('idle-after-sample');samples.push(await io.sample(label));
 }
 if(io.retireProbe)await io.retireProbe();
 await io.disconnect();a.equal(await io.generation(),'');a.deepEqual(await io.identity(),owner);
 a.equal(await io.verifyPeer(1,true),true);
 return {connectionGenerations:1,completedCaptures:1,verifiedBytes:96,storageCleared:true,
  retired:true,samples,idleVisits:mode==='visit'?2:0,durations,noNewCaptures:true,fullMemoryQualification:false,reviewedLimitsApplied:false};
}
module.exports={driveIdleSeed,parkUntil,LABELS};
