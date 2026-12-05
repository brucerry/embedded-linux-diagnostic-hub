'use strict';
const t=require('node:test'),a=require('node:assert/strict');
const {pair}=require('./main-memory-pair.cjs'),{ASAR}=require('./gui.cjs');
const sha='f'.repeat(64),exit={driverExit:0,noOwnedChildren:true,releaseAcceptance:false};
function make(pid,sampled){
    const att={packageSha256:sha,asarSha256:ASAR,executableSha256:'a'.repeat(64),mountType:'fuse',pid,rendererPid:pid+1,startTick:'100'};
    const group=(count,n)=>({count,totalPssBytes:n*1024,anonPssBytes:n*1024,filePssBytes:0,shmemPssBytes:0});
    const rows=[0,1,2,3].map(c=>({cycle:c,tMs:12000*(c+1),
        rootedRssBytes:200*1024,rootedPssBytes:(180+c)*1024,sharedCount:2,osOnlyCount:1,appOnlyCount:0,
        pssByRole:{main:group(1,70+c),renderer:group(1,50),'electron-helper':null,'os-only':group(1,60)}}));
    const result={timedAdmission:{before:att,after:{...att}},kind:'same-job-appimage-gui',artifactSHA256:sha,asarSHA256:ASAR,filesystem:'fuse',normalExit:true,mountReleased:true,
        chromiumSandboxEnabled:true,releaseAcceptance:false,fullMemoryQualification:false,
        nativeFamilyDiagnostic:{kind:'packaged-native-export-role-smoke',primaryIdentitiesStable:true,
          sandboxOwnership:'rooted-process-observation-only',allRequiredCases:false,reviewedLimitsApplied:false,fullMemoryQualification:false,coverageCredit:false,
          warmupMs:12000,warmupCycles:1,measuredMs:36000,cycles:3,rows}};
    if(sampled)result.nativeFamilyDiagnostic.mainHeapSamples=[0,3].map(c=>({cycle:c,pssAtMs:rows[c].tMs,heapAtMs:rows[c].tMs+3,counters:{heapUsed:30+c,heapTotal:80,external:20,arrayBuffers:0}}));
    return result;
}
t('matched pair exposes separate counters without qualification or attribution claim',()=>{
    const result=pair(make(100,true),exit,make(200,false),exit,sha);
    a.equal(result.controlMainAnonPssDelta,3072);
    a.equal(result.countersDelta.heapUsed,3);
    a.equal(result.exactAnonymousAttribution,false);
    a.equal(result.fullMemoryQualification,false);
});
t('reject identity reuse, measurements in control, absent sampled data, wide bracket',()=>{
    for(const [s,c] of [[make(100,true),make(100,false)],[make(100,true),make(200,true)],[make(100,false),make(200,false)]])
        a.throws(()=>pair(s,exit,c,exit,sha));
    const s=make(100,true);s.nativeFamilyDiagnostic.mainHeapSamples[1].heapAtMs+=3001;
    a.throws(()=>pair(s,exit,make(200,false),exit,sha));
});

function early(pid,sampled){
    const r=make(pid,false),v=r.nativeFamilyDiagnostic;
    v.kind='packaged-native-export-role-early';
    v.warmupMs=300000;v.warmupCycles=25;v.measuredMs=480000;v.cycles=40;
    const row=v.rows[0];
    v.rows=[0,10,20,30,40].map(c=>({...row,cycle:c,tMs:300000+12000*c}));
    if(sampled)v.mainHeapSamples=[0,20,40].map(c=>({cycle:c,pssAtMs:300000+12000*c,heapAtMs:300001+12000*c,
        counters:{heapUsed:30+c,heapTotal:90,external:20,arrayBuffers:0}}));
    return r;
}
t('early receipt reports halfway and ending separately but cannot masquerade as short or full',()=>{
    const s=early(100,true),c=early(200,false);
    const r=pair(s,exit,c,exit,sha,true);
    a.equal(r.kind,'linux-main-heap-paired-early');
    a.equal(r.cyclesEach,40);
    a.equal(r.halfway.countersDelta.heapUsed,20);
    a.equal(r.countersDelta.heapUsed,40);
    a.equal(r.fullMemoryQualification,false);
    a.throws(()=>pair(s,exit,c,exit,sha));
    s.nativeFamilyDiagnostic.mainHeapSamples.pop();
    a.throws(()=>pair(s,exit,c,exit,sha,true));
});
