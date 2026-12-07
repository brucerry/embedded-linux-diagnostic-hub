'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {mixedMeasured,byMode}=require('./repeated-stored-results-memory.cjs');
const integerOrNull=x=>x===null||Number.isSafeInteger(x);
function admit(gui,outer,image,asar,arm){
    a.ok(arm==='normal'||arm==='mixed');
    for(const d of [image,asar])a.match(d,/^[a-f0-9]{64}$/);
    a.equal(gui.artifactSHA256,image);a.equal(gui.asarSHA256,asar);
    for(const k of ['normalExit','mountReleased','chromiumSandboxEnabled'])a.equal(gui[k],true);
    a.equal(outer.noOwnedChildren,true);a.equal(outer.driverExit,0);
    a.equal(gui.releaseAcceptance,false);a.equal(gui.fullMemoryQualification,false);
    const r=gui.resultsSeriesEvidence;
    for(const k of ['oneLaunch','ownerStable','equalCatalog','verifiedData','twoSaveAttemptsPerCycle','finalCatalogEmpty'])
        a.equal(r[k],true);
    a.equal(r.gc,'normal');a.equal(r.normalOnly,arm==='normal');a.equal(r.checkpoints,27);
    const t=r.timing;
    a.equal(t.slotMs,30000);a.equal(t.warmupCycles,6);a.equal(t.measuredCycles,20);
    a.equal(t.completionSlackMs,5000);
    for (const [x,min] of [[t.warmupMs,180000],[t.measuredMs,600000]])
        a.ok(Number.isSafeInteger(x)&&x>=min&&x<=min+5000);
    a.equal(r.reviewedLimitsApplied,false);a.equal(r.fullMemoryQualification,false);
    const m=r.measured;
    for(const k of ['warmup','measured','finalFive']){
        const g=m[k];a.deepEqual(Object.keys(g.roles),['main','renderer','helpers']);
        const rs=Object.values(g.roles);a.ok(rs.every(integerOrNull));
        a.equal(g.pssDeltaBytes,rs.includes(null)?null:rs.reduce((a,b)=>a+b,0));
        a.ok(integerOrNull(g.pssDeltaBytes));
    }
    a.deepEqual(m.modes,arm==='normal'?Array(20).fill('normal'):mixedMeasured);
    const rows=m.measuredPssByCycle;
    a.equal(rows.length,20);a.ok(rows.every(integerOrNull));
    a.deepEqual(m.byMode,byMode(rows,m.modes));
    for(const [group,subset] of [[m.measured,rows],[m.finalFive,rows.slice(-5)]]){
        if(!subset.includes(null))a.equal(group.pssDeltaBytes,subset.reduce((a,b)=>a+b,0));
    }
    return {arm,image,asar,timing:t,measured:m,cleanExit:true,releaseQualified:false,
        order:arm==='normal'?1:2,measuredAttempts:40,expectedCompletedWrites:arm==='normal'?40:28};
}
if(require.main===module){
    const [run,image,asar,arm]=process.argv.slice(2);
    a.equal(process.argv.length,6);a.ok(['normal','mixed'].includes(arm));a.ok(path.isAbsolute(run));
    const read=suffix=>JSON.parse(fs.readFileSync(path.join(run,arm+'-'+suffix+'.json'),'utf8'));
    const receipt=admit(read('gui'),read('exit'),image,asar,arm);
    console.log('::notice title=Packaged paired timed Save arm::'+JSON.stringify({source:process.env.HUB_PRODUCT_SHA,...receipt}));
}
module.exports={admit};
