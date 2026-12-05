'use strict';
const t=require('node:test'),a=require('node:assert/strict'),{ASAR}=require('./gui.cjs'),{project,publish}=require('./native-family-summary.cjs');
const sha='f'.repeat(64),exit={driverExit:0,noOwnedChildren:true,releaseAcceptance:false};
const make=()=>({timedAdmission:{before:{packageSha256:sha,asarSha256:ASAR,executableSha256:'b'.repeat(64),mountType:'fuse',pid:123,rendererPid:124,startTick:'10',mount:'/tmp/should-not-print'},after:{packageSha256:sha,asarSha256:ASAR,executableSha256:'b'.repeat(64),mountType:'fuse',pid:123,rendererPid:124,startTick:'10',mount:'/tmp/should-not-print'}},kind:'same-job-appimage-gui',artifactSHA256:sha,asarSHA256:ASAR,filesystem:'fuse',normalExit:true,mountReleased:true,
    chromiumSandboxEnabled:true,releaseAcceptance:false,fullMemoryQualification:false,
    nativeFamilyDiagnostic:{kind:'packaged-native-export-family-timing',primaryIdentitiesStable:true,
        sandboxOwnership:'rooted-process-observation-only',allRequiredCases:false,reviewedLimitsApplied:false,fullMemoryQualification:false,coverageCredit:false,
        warmupMs:300000,warmupCycles:25,measuredMs:1800000,cycles:150,
        rows:Array.from({length:16},(_,i)=>({cycle:i*10,tMs:300000+i*120000,
            rootedRssBytes:200*1048576,rootedPssBytes:180*1048576,sharedCount:4,osOnlyCount:3,appOnlyCount:0,private:'never print this'}))}});
t('emit only scoped observations after independent shutdown, never partial PSS',()=>{
    const g=make(),r=project(g,exit,sha);
    a.equal(r.cycles,150);a.equal(r.measurements.at(-1)[3],180*1048576);
    a.ok(!publish(r).notice.includes('never print this'));
    g.nativeFamilyDiagnostic.rows[4].rootedPssBytes=null;
    const p=project(g,exit,sha);
    a.equal(p.pssSamples,15);a.ok(p.measurements.every(x=>x[3]===null));
});
t('reject case-credit claims, fake timing, candidate mismatches and surviving children',()=>{
    for(const patch of [{warmupMs:299999},{measuredMs:1799999},{cycles:99},{primaryIdentitiesStable:false},{coverageCredit:true}]){
        const g=make();Object.assign(g.nativeFamilyDiagnostic,patch);a.throws(()=>project(g,exit,sha));
    }
    a.throws(()=>project(make(),{...exit,noOwnedChildren:false},sha));
    a.throws(()=>project(make(),exit,'e'.repeat(64)));
    const b=make();b.nativeFamilyDiagnostic.rows[4].tMs=300000;a.throws(()=>project(b,exit,sha));
});

t('require matched live package identity without exposing process detail',()=>{
    const good=project(make(),exit,sha);
    a.equal(good.livePackageIdentity,true);
    a.ok(!publish(good).notice.includes('should-not-print'));
    a.throws(()=>project({...make(),timedAdmission:null},exit,sha));
    for(const change of [{startTick:'11'},{pid:125},{rendererPid:125},{executableSha256:'c'.repeat(64)}]){
        const f=make();Object.assign(f.timedAdmission.after,change);a.throws(()=>project(f,exit,sha));
    }
    const wrong=make();for(const side of ['before','after'])wrong.timedAdmission[side].packageSha256='c'.repeat(64);
    a.throws(()=>project(wrong,exit,sha));
});
