'use strict';
const a=require('node:assert/strict');
const roles=['main','renderer','helpers'];
const lanes=['match','exclude'];
function auditPreviewPair(rows,{image,asar}){
    a.match(image,/^[a-f0-9]{64}$/);a.match(asar,/^[a-f0-9]{64}$/);
    a.equal(rows.length,lanes.length);
    const result=rows.map(({gui,closure},i)=>{
        const p=gui.timedSshEvidence;
        a.equal(closure.noOwnedChildren,true);a.equal(closure.driverExit,0);
        a.equal(gui.artifactSHA256,image);a.equal(gui.asarSHA256,asar);
        for(const k of ['normalExit','mountReleased','chromiumSandboxEnabled'])a.equal(gui[k],true);
        a.equal(gui.releaseAcceptance,false);
        a.equal(p.workload,'persistent-preview-'+lanes[i]);
        a.deepEqual(p.shown,Array(3).fill(i===0));
        a.equal(p.mode,'normal');a.equal(p.connectionGenerations,1);
        a.equal(p.completedCaptures,3);a.equal(p.verifiedBytes,288);
        a.equal(p.uiCleared,false);a.equal(p.storageCleared,true);a.equal(p.retired,true);
        a.equal(p.fullMemoryQualification,false);a.equal(p.reviewedLimitsApplied,false);
        a.deepEqual(p.samples.map(x=>x.label),['connected-empty','stored-1','storage-cleared-1','stored-2','storage-cleared-2','stored-3','storage-cleared-3']);
        const readings=p.samples.map(x=>{
            a.ok(Number.isSafeInteger(x.processCount)&&x.processCount>=3);
            a.equal(x.pssObserved,x.processCount);
            a.deepEqual(Object.keys(x.rolePssBytes).sort(),roles.slice().sort());
            const perRole=roles.map(k=>x.rolePssBytes[k]);
            a.ok(perRole.every(v=>Number.isSafeInteger(v)&&v>0));
            a.equal(x.pssBytes,perRole.reduce((v,n)=>v+n,0));
            return [x.label,x.pssBytes,...perRole];
        });
        return {path:lanes[i],captures:3,cleanExit:true,readings};
    });
    return {image,asar,readingsColumns:['phase','totalPssBytes','mainPssBytes','rendererPssBytes','helperPssBytes'],
        lanes:result,fullMemoryQualification:false,releaseQualified:false};
}
module.exports={auditPreviewPair};
