'use strict';
const a=require('node:assert/strict'),test=require('node:test');
const {check}=require('./full-duration-save-receipt.cjs');
const image='a'.repeat(64),asar='b'.repeat(64);
const exit={driverExit:0,noOwnedChildren:true,releaseAcceptance:false,adoptedChildrenReaped:1};
function fixture(imageHash,archive,arm,probe){
    const r={oneLaunch:true,ownerStable:true,equalCatalog:true,verifiedData:true,twoSaveAttemptsPerCycle:true,
        finalCatalogEmpty:true,gc:arm,scope:'linux-stored-save-workload-only',rolesObserved:['main','renderer','helpers'],
        reviewedLimitsApplied:false,fullMemoryQualification:false,checkpoints:probe?2:118};
    if(probe)r.diagnostic={elapsedMs:18021,slotMs:18000};
    else Object.assign(r,{normalOnly:true,timing:{warmupCycles:17,measuredCycles:100,slotMs:18000,warmupMs:306021,measuredMs:1800042,
        measurementWindow:{schemaVersion:1,clock:'process-performance-now/v1',warmupStartMs:0,warmupEndMs:306021,
            measuredStartMs:306022,measuredEndMs:2106064,completedCycles:100}},
        measured:{modes:Array(100).fill('normal'),measuredPssByCycle:Array(100).fill(1)}});
    return {artifactSHA256:imageHash,asarSHA256:archive,normalExit:true,mountReleased:true,chromiumSandboxEnabled:true,
        releaseAcceptance:false,fullMemoryQualification:false,resultsSeriesEvidence:r,
        fullDurationLifetime:{imageHash,asar:archive,bootJoinSHA256:'e'.repeat(64),ownerJoinSHA256:(arm==='normal'?'c':'d').repeat(64),
            mainRendererRetired:true,ownedMountRetired:true,externalObserverRequired:true,releaseAcceptance:false}};
}
for(const arm of ['normal','forced'])for(const probe of [true,false])test('admits '+arm+' '+(probe?'short probe':'duration workload only'),()=>{
    const q=check(fixture(image,asar,arm,probe),exit,arm,image,asar,probe);
    a.equal(q.releaseQualified,false);
});
for(const edit of [
 x=>x.fullDurationLifetime.mainRendererRetired=false,x=>x.fullDurationLifetime.ownerJoinSHA256='unsafe',
 x=>x.fullDurationLifetime.imageHash='f'.repeat(64),x=>x.resultsSeriesEvidence.timing.measurementWindow.completedCycles=99,
 x=>x.resultsSeriesEvidence.timing.measurementWindow.measuredStartMs=306020,
 x=>x.resultsSeriesEvidence.checkpoints=117,x=>x.resultsSeriesEvidence.measured.measuredPssByCycle.pop(),
 x=>x.resultsSeriesEvidence.reviewedLimitsApplied=true,
])test('refuses mismatched or incomplete receipt',()=>{
    const x=fixture(image,asar,'normal',false);edit(x);
    a.throws(()=>check(x,exit,'normal',image,asar,false));
});
test('requires the external observer and never substitutes admission for the long workload',()=>{
    a.throws(()=>check(fixture(image,asar,'normal',false),{...exit,noOwnedChildren:false},'normal',image,asar));
    a.throws(()=>check(fixture(image,asar,'normal',true),exit,'normal',image,asar));
});
module.exports={fixture,exit};
