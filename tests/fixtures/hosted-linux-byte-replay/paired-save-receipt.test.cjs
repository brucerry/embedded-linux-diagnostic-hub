'use strict';
const a=require('node:assert/strict'),test=require('node:test');
const {admit}=require('./paired-save-receipt.cjs');
const {mixedMeasured,byMode}=require('./repeated-stored-results-memory.cjs');
const image='a'.repeat(64),asar='b'.repeat(64);
const retired={noOwnedChildren:true,driverExit:0};
function fixture(digest,archive,arm){
    const modes=arm==='normal'?Array(20).fill('normal'):[...mixedMeasured],rows=Array(20).fill(1);
    const group=n=>({roles:{main:n,renderer:0,helpers:0},pssDeltaBytes:n});
    return {artifactSHA256:digest,asarSHA256:archive,normalExit:true,mountReleased:true,
        chromiumSandboxEnabled:true,releaseAcceptance:false,fullMemoryQualification:false,
        resultsSeriesEvidence:{oneLaunch:true,ownerStable:true,equalCatalog:true,verifiedData:true,
            twoSaveAttemptsPerCycle:true,finalCatalogEmpty:true,gc:'normal',normalOnly:arm==='normal',checkpoints:27,
            timing:{slotMs:30000,warmupCycles:6,measuredCycles:20,completionSlackMs:5000,warmupMs:180030,measuredMs:600040},
            reviewedLimitsApplied:false,fullMemoryQualification:false,
            measured:{warmup:group(5),measured:group(20),finalFive:group(5),modes,measuredPssByCycle:rows,byMode:byMode(rows,modes)}}};
}
for(const arm of ['normal','mixed'])test('admits complete '+arm+' arm',()=>{
    const r=admit(fixture(image,asar,arm),retired,image,asar,arm);
    a.equal(r.measuredAttempts,40);
    a.equal(r.expectedCompletedWrites,arm==='normal'?40:28);
});
for(const [label,mutate] of [
    ['image',x=>x.artifactSHA256='c'.repeat(64)],['mount',x=>x.mountReleased=false],
    ['qualification',x=>x.releaseAcceptance=true],['duration',x=>x.resultsSeriesEvidence.timing.measuredMs=599999],
    ['checkpoint coverage',x=>x.resultsSeriesEvidence.checkpoints=26],['mode order',x=>x.resultsSeriesEvidence.measured.modes[1]='normal'],
    ['sample coverage',x=>x.resultsSeriesEvidence.measured.measuredPssByCycle.pop()],
    ['adjacent sum',x=>x.resultsSeriesEvidence.measured.finalFive.pssDeltaBytes=99],
    ['missing role',x=>x.resultsSeriesEvidence.measured.measured.roles.main=null],
])test('refuses invalid '+label,()=>{
    const r=fixture(image,asar,'mixed');mutate(r);
    a.throws(()=>admit(r,retired,image,asar,'mixed'));
});
test('requires external retirement before admitting a normal arm',()=>{
    a.throws(()=>admit(fixture(image,asar,'normal'),{...retired,noOwnedChildren:false},image,asar,'normal'));
});
module.exports={fixture,retired};
