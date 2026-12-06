'use strict';
const a=require('node:assert/strict');
const roles=['main','renderer','helpers'];
const lanes=['scroll-on','scroll-off'];
const {KEYS,DOM_KEYS}=require('./renderer-heap-calibration.cjs');
const {LABELS}=require('./idle-seed.cjs');
function auditHeadingPair(rows,{image,asar}){
    a.match(image,/^[a-f0-9]{64}$/);a.match(asar,/^[a-f0-9]{64}$/);
    a.equal(rows.length,lanes.length);
    const result=rows.map(({gui,closure},i)=>{
        const p=gui.timedSshEvidence;
        a.equal(closure.noOwnedChildren,true);a.equal(closure.driverExit,0);
        a.equal(gui.artifactSHA256,image);a.equal(gui.asarSHA256,asar);
        for(const k of ['normalExit','mountReleased','chromiumSandboxEnabled'])a.equal(gui[k],true);
        a.equal(gui.releaseAcceptance,false);
        a.equal(p.workload,'persistent-heading-'+lanes[i]);
        a.equal(p.mode,'normal');a.equal(p.connectionGenerations,1);
        a.equal(p.completedCaptures,1);a.equal(p.verifiedBytes,96);
        a.equal(p.noNewCaptures,true);a.equal(p.storageCleared,true);a.equal(p.retired,true);
        a.equal(p.fullMemoryQualification,false);a.equal(p.reviewedLimitsApplied,false);
        a.deepEqual(p.samples.map(x=>x.label),LABELS);
        const readings=p.samples.map(x=>{
            a.ok(Number.isSafeInteger(x.processCount)&&x.processCount>=3);
            a.equal(x.pssObserved,x.processCount);
            a.deepEqual(Object.keys(x.rolePssBytes).sort(),roles.slice().sort());
            const perRole=roles.map(k=>x.rolePssBytes[k]);
            a.ok(perRole.every(v=>Number.isSafeInteger(v)&&v>0));
            a.equal(x.pssBytes,perRole.reduce((v,n)=>v+n,0));
            return [x.label,x.pssBytes,...perRole];
        });
        a.equal(p.idleVisits,2);a.equal(p.focusedSteps,8);
        a.deepEqual(p.scrollProof,{requested:8,forwarded:i===0?8:0,restored:true});
        a.equal(p.durations.length,2);a.ok(p.durations.every(v=>Number.isSafeInteger(v)&&v>=3000&&v<=3650));
        a.deepEqual(p.heapProbes.map(x=>x[0]),LABELS);
        p.heapProbes.forEach(([label,before,after,counters])=>{
            a.equal(before,readings.find(x=>x[0]===label)[3]);
            a.ok(Number.isSafeInteger(after)&&after>0);
            {
                a.equal(counters.length,KEYS.length+DOM_KEYS.length);
                a.ok(counters.every(x=>Number.isSafeInteger(x)&&x>=0));
                a.ok(counters[1]>0&&counters[0]<=counters[1]&&counters[4]>0&&counters[5]>0);
            }
        });
        return {path:lanes[i],captures:1,cleanExit:true,readings,heapProbes:p.heapProbes,idleVisits:p.idleVisits,durations:p.durations,scrollProof:p.scrollProof,focusedSteps:p.focusedSteps};
    });
    return {image,asar,readingsColumns:['phase','totalPssBytes','mainPssBytes','rendererPssBytes','helperPssBytes'],
        heapCounterColumns:KEYS,domCounterColumns:DOM_KEYS,lanes:result,fullMemoryQualification:false,releaseQualified:false};
}
module.exports={auditHeadingPair};
