'use strict';
const a=require('node:assert/strict'),{test}=require('node:test');
const {auditPair}=require('./persistent-timed-pair.cjs');
const {driveTimed}=require('./persistent-capture.cjs');
const {runTimedNative}=require('./timed-native-cycle.cjs');
const {next}=require('./rearm-capture.cjs');
const image='a'.repeat(64),asar='b'.repeat(64);
const uid=n=>'00000000-0000-4000-8000-'+n.toString(16).padStart(12,'0');
const fixture=(details, fault)=>{
    let count=0,now=0,active=true,row=null,shown=false,opened=0;
    return {io:{
        generation:async()=>active?'one':'',identity:async()=>fault==='renderer'&&count?'changed':'renderer',
        catalog:async()=>row?[row]:[],run:async()=>{
            row={id:uid(++count),state:'complete',committedBytes:96,pendingObservation:null,header:{transport:'ssh',command:next}};
            return {completion:'exit',bytes:96};
        },
        verifyPeer:async(n,final)=>count===n&&final===!active&&!(fault==='leaked'&&n===20),
        openUi:async id=>{a.equal(details,true);a.equal(id,row.id);a.equal(shown,false);shown=true;opened++;return true;},
        clearUi:async id=>{a.equal(id,row.id);a.equal(shown,true);shown=false;return true;},
        deleteOne:async id=>{a.equal(shown,false);a.equal(id,row.id);if(fault!=='not-deleted'||count<20)row=null;return true;},
        settle:async()=>{now+=1000;},sample:async label=>({label,now}),
        disconnect:async()=>{active=false;},
    }, options:{details,runTiming:x=>runTimedNative({...x,now:()=>now,wait:async ms=>{now+=ms;}})},
    opened:()=>opened};
};
for(const details of [false,true])test('timed persistent run, details='+details,async()=>{
    const s=fixture(details);const r=await driveTimed(s.io,s.options);
    a.equal(r.measuredCycles,100);a.equal(r.warmupCycles,17);a.equal(r.verifiedBytes,117*96);
    a.equal(r.detailsOpened,details?117:0);a.equal(s.opened(),r.detailsOpened);
    a.equal(r.measuredMs,1800000);a.equal(r.fullMemoryQualification,false);
});
for(const fault of ['renderer','leaked','not-deleted'])test('timed driver rejects '+fault,async()=>{
    const s=fixture(false,fault);await a.rejects(()=>driveTimed(s.io,s.options));
});
const testRows=()=>['control','details'].map((arm,i)=>{
    const point=(label,pssBytes)=>({label,pssBytes,processCount:3,pssObserved:3});
    const role=(beforePssBytes,afterPssBytes)=>({beforePssBytes,afterPssBytes,beforeProcesses:1,afterProcesses:1,
        stable:true,comparable:true,pssDeltaBytes:afterPssBytes-beforePssBytes});
    return {closure:{noOwnedChildren:true,driverExit:0},gui:{artifactSHA256:image,asarSHA256:asar,
        normalExit:true,mountReleased:true,chromiumSandboxEnabled:true,releaseAcceptance:false,timedSshEvidence:{
        kind:'native-ssh-memory-timing',mode:'normal',workload:'persistent-timed-'+arm,connectionGenerations:1,
        warmupMs:306000,measuredMs:1800000,warmupCycles:17,measuredCycles:100,completedCaptures:117,verifiedBytes:11232,
        detailsOpened:i?117:0,storageCleared:true,retired:true,fullMemoryQualification:false,reviewedLimitsApplied:false,
        cold:point('cold',4700),measuredBaseline:point('measured-baseline',5000),final:point('measured-final',5100),
        rolePss:{fullMemoryQualification:false,roles:{main:role(2000,2000),renderer:role(2000,2100),helpers:role(1000,1000)}}}}};
});
test('admit only matched exact pair; no qualification claim',()=>{
    const x=auditPair(testRows(),{image,asar});a.equal(x.lanes[1].roleDeltasBytes.renderer,100);a.equal(x.releaseQualified,false);
});
for(const [name,mutate] of [
 ['short',x=>x.measuredMs--],['unmatched warmup',x=>x.warmupCycles++],
 ['missing bytes',x=>x.verifiedBytes--],['missing close',x=>x.retired=false],
 ['mismatched detail use',x=>x.detailsOpened=0],['different sample',x=>x.final.pssBytes++],
 ['incomplete PSS',x=>x.final.pssObserved--],['invalid renderer',x=>x.rolePss.roles.renderer.comparable=false],
 ['memory claim',x=>x.fullMemoryQualification=true],
])test('pair rejects '+name,()=>{
    const rows=testRows();mutate(rows[1].gui.timedSshEvidence);a.throws(()=>auditPair(rows,{image,asar}));
});
test('pair rejects missing shutdown or different binary',()=>{
    const rows=testRows();rows[0].closure.noOwnedChildren=false;a.throws(()=>auditPair(rows,{image,asar}));
    const other=testRows();other[0].gui.artifactSHA256='c'.repeat(64);a.throws(()=>auditPair(other,{image,asar}));
});
