'use strict';
const a=require('node:assert/strict');
const roles=['main','renderer','helpers'];
function auditPair(lanes,{image,asar}){
    a.match(image,/^[a-f0-9]{64}$/);a.match(asar,/^[a-f0-9]{64}$/);
    a.equal(lanes.length,2);
    const passing=lanes.map(({closure,gui},i)=>{
        const p=gui.timedSshEvidence;
        a.equal(closure.noOwnedChildren,true);a.equal(closure.driverExit,0);
        a.equal(gui.artifactSHA256,image);a.equal(gui.asarSHA256,asar);
        for(const k of ['normalExit','mountReleased','chromiumSandboxEnabled'])a.equal(gui[k],true);
        a.equal(gui.releaseAcceptance,false);
        a.equal(p.kind,'native-ssh-memory-timing');a.equal(p.mode,'normal');
        a.equal(p.workload,i?'persistent-timed-details':'persistent-timed-control');
        a.equal(p.connectionGenerations,1);
        a.ok(Number.isFinite(p.warmupMs)&&p.warmupMs>=300000&&Number.isFinite(p.measuredMs)&&p.measuredMs>=1800000&&
            p.warmupMs+p.measuredMs<4200000);
        a.ok(Number.isSafeInteger(p.warmupCycles)&&p.warmupCycles>=1&&p.warmupCycles<=32);
        a.ok(Number.isSafeInteger(p.measuredCycles)&&p.measuredCycles>=100&&p.measuredCycles<=150);
        a.equal(p.completedCaptures,p.warmupCycles+p.measuredCycles);
        a.equal(p.verifiedBytes,p.completedCaptures*96);
        a.equal(p.detailsOpened,i?p.completedCaptures:0);
        a.equal(p.storageCleared,true);a.equal(p.retired,true);
        a.equal(p.fullMemoryQualification,false);a.equal(p.reviewedLimitsApplied,false);
        const points=[p.cold,p.measuredBaseline,p.final];
        a.deepEqual(points.map(x=>x.label),['cold','measured-baseline','measured-final']);
        for(const x of points){
            a.ok(Number.isSafeInteger(x.processCount)&&x.processCount>=3&&Number.isSafeInteger(x.pssBytes)&&x.pssBytes>0);
            a.equal(x.pssObserved,x.processCount);
        }
        const sums=[0,0];
        const groups=p.rolePss.roles;
        a.equal(p.rolePss.fullMemoryQualification,false);
        a.deepEqual(Object.keys(groups).sort(),roles.slice().sort());
        const deltas={};
        for(const name of roles){
            const r=groups[name];
            if(name!=='helpers'){a.equal(r.beforeProcesses,1);a.equal(r.afterProcesses,1);a.equal(r.comparable,true);}
            for (const [j,key] of ['beforePssBytes','afterPssBytes'].entries()){
                a.ok(Number.isSafeInteger(r[key])&&r[key]>0);
                sums[j]+=r[key];
            }
            if(r.comparable){a.equal(r.stable,true);a.equal(r.pssDeltaBytes,r.afterPssBytes-r.beforePssBytes);}
            else a.equal(r.pssDeltaBytes,null);
            deltas[name]=r.pssDeltaBytes;
        }
        a.deepEqual(sums,[p.measuredBaseline.pssBytes,p.final.pssBytes]);
        return {workload:p.workload,warmupCycles:p.warmupCycles,measuredCycles:p.measuredCycles,
            warmupMs:p.warmupMs,measuredMs:p.measuredMs,completedCaptures:p.completedCaptures,
            beforePssBytes:sums[0],afterPssBytes:sums[1],roleDeltasBytes:deltas};
    });
    a.equal(passing[0].warmupCycles,passing[1].warmupCycles);
    a.equal(passing[0].measuredCycles,passing[1].measuredCycles);
    return {image,asar,lanes:passing,fullMemoryQualification:false,releaseQualified:false};
}
module.exports={auditPair};
