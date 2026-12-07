'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
function check(gui,independent,arm,image,asar,probe=false){
    a.ok(arm==='normal'||arm==='forced');
    for(const digest of [image,asar])a.match(digest,/^[a-f0-9]{64}$/);
    a.equal(gui.artifactSHA256,image);a.equal(gui.asarSHA256,asar);
    for(const k of ['normalExit','mountReleased','chromiumSandboxEnabled'])a.equal(gui[k],true);
    a.equal(gui.releaseAcceptance,false);a.equal(gui.fullMemoryQualification,false);
    a.equal(independent.driverExit,0);a.equal(independent.noOwnedChildren,true);a.equal(independent.releaseAcceptance,false);
    a.ok(Number.isSafeInteger(independent.adoptedChildrenReaped)&&independent.adoptedChildrenReaped>=0);
    const b=gui.fullDurationLifetime;
    a.equal(b.imageHash,image);a.equal(b.asar,asar);
    for(const k of ['bootJoinSHA256','ownerJoinSHA256'])a.match(b[k],/^[a-f0-9]{64}$/);
    for(const k of ['mainRendererRetired','ownedMountRetired','externalObserverRequired'])a.equal(b[k],true);
    a.equal(b.releaseAcceptance,false);
    const r=gui.resultsSeriesEvidence;
    for(const k of ['oneLaunch','ownerStable','equalCatalog','verifiedData','twoSaveAttemptsPerCycle','finalCatalogEmpty'])
        a.equal(r[k],true);
    a.equal(r.gc,arm);a.equal(r.scope,'linux-stored-save-workload-only');
    a.deepEqual(r.rolesObserved,['main','renderer','helpers']);
    a.equal(r.reviewedLimitsApplied,false);a.equal(r.fullMemoryQualification,false);
    if(probe){
        a.equal(r.checkpoints,2);a.equal(r.timing,undefined);
        a.equal(r.diagnostic.slotMs,18000);
        a.ok(Number.isSafeInteger(r.diagnostic.elapsedMs)&&r.diagnostic.elapsedMs>=18000&&r.diagnostic.elapsedMs<=23000);
        return {arm,image,asar,ownerJoinSHA256:b.ownerJoinSHA256,bootJoinSHA256:b.bootJoinSHA256,
            admissionProbe:r.diagnostic,externalRetirement:true,releaseQualified:false};
    }
    a.equal(r.normalOnly,true);
    const t=r.timing,w=t.measurementWindow;
    a.equal(t.warmupCycles,17);a.equal(t.measuredCycles,100);a.equal(r.checkpoints,118);a.equal(t.slotMs,18000);
    a.equal(w.schemaVersion,1);a.equal(w.clock,'process-performance-now/v1');a.equal(w.completedCycles,100);
    for(const k of ['warmupStartMs','warmupEndMs','measuredStartMs','measuredEndMs'])
        a.ok(Number.isFinite(w[k])&&w[k]>=0);
    a.ok(w.measuredStartMs>=w.warmupEndMs);
    a.equal(t.warmupMs,Math.floor(w.warmupEndMs-w.warmupStartMs));
    a.equal(t.measuredMs,Math.floor(w.measuredEndMs-w.measuredStartMs));
    a.ok(t.warmupMs>=306000&&t.warmupMs<=311000&&t.measuredMs>=1800000&&t.measuredMs<=1805000);
    a.deepEqual(r.measured.modes,Array(100).fill('normal'));
    a.equal(r.measured.measuredPssByCycle.length,100);
    a.ok(r.measured.measuredPssByCycle.every(n=>n===null||Number.isSafeInteger(n)));
    return {arm,image,asar,ownerJoinSHA256:b.ownerJoinSHA256,bootJoinSHA256:b.bootJoinSHA256,
        timing:t,checkpoints:r.checkpoints,rolesObserved:r.rolesObserved,measured:r.measured,
        normalExit:true,externalRetirement:true,qualificationScope:r.scope,releaseQualified:false};
}
if(require.main===module){
    const [run,image,asar,arm,tag]=process.argv.slice(2);
    const probe=tag==='probe';
    a.equal(process.argv.length,probe?7:6);
    a.ok(path.isAbsolute(run)&&['normal','forced'].includes(arm));
    const get=(mode,suffix)=>JSON.parse(fs.readFileSync(path.join(run,mode+'-'+suffix+'.json'),'utf8'));
    const read=mode=>check(get(mode,'gui'),get(mode,'exit'),mode,image,asar,probe);
    const r=read(arm);
    if(arm==='forced'){
        const prior=read('normal');
        a.equal(r.bootJoinSHA256,prior.bootJoinSHA256);
        a.notEqual(r.ownerJoinSHA256,prior.ownerJoinSHA256);
    }
    console.log('::notice title=Linux Save workload arm::'+JSON.stringify({source:process.env.HUB_PRODUCT_SHA,...r}));
}
module.exports={check};
