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

t('role breakdown uses fixed groups reconciled to total, and rejects extra identity data',()=>{
    const g=make();
    const role=(count,miB)=>({count,totalPssBytes:miB*1048576,
        anonPssBytes:null,filePssBytes:0,shmemPssBytes:null});
    g.nativeFamilyDiagnostic.rows[0].pssByRole={
        main:role(1,70),renderer:role(1,50),'electron-helper':role(2,50),'os-only':role(3,10)};
    const shown=project(g,exit,sha);
    a.deepEqual(shown.roleSamples[0],[
        0,[1,70*1048576,null,0,null],[1,50*1048576,null,0,null],
        [2,50*1048576,null,0,null],[3,10*1048576,null,0,null]]);
    a.equal(shown.roleSamples[1],null);
    a.ok(publish(shown).notice.length<4096);
    g.nativeFamilyDiagnostic.rows[0].pssByRole.main.pid=123;
    a.throws(()=>project(g,exit,sha));
    delete g.nativeFamilyDiagnostic.rows[0].pssByRole.main.pid;
    g.nativeFamilyDiagnostic.rows[0].pssByRole.main.count=2;
    a.throws(()=>project(g,exit,sha));
});

t('short role proof requires complete samples and cannot be accepted as a long run',()=>{
    const g=make(),v=g.nativeFamilyDiagnostic;
    const role=(count,miB)=>({count,totalPssBytes:miB*1048576,anonPssBytes:null,filePssBytes:0,shmemPssBytes:null});
    Object.assign(v,{kind:'packaged-native-export-role-smoke',warmupMs:12000,warmupCycles:1,measuredMs:36000,cycles:3,
        rows:[0,1,2,3].map(i=>({...v.rows[0],cycle:i,tMs:12000*(i+1),
            pssByRole:{main:role(1,70),renderer:role(1,50),'electron-helper':role(2,50),'os-only':role(3,10)}}))});
    a.throws(()=>project(g,exit,sha));
    const r=project(g,exit,sha,true);
    a.equal(r.kind,'hub-linux-native-export-role-smoke');a.equal(r.roleSamples.length,4);
    a.equal(r.fullMemoryQualification,false);a.ok(publish(r).notice.length<4096);
    v.rows[1].pssByRole=null;
    a.throws(()=>project(g,exit,sha,true),/complete role samples/);
});
