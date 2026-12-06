'use strict';
const a=require('node:assert/strict'),{test}=require('node:test');
const {drive}=require('./persistent-capture.cjs'),{next}=require('./rearm-capture.cjs');
const {auditPreviewPair}=require('./short-preview-pair.cjs');
test('short cycles close exact rows without opening details',async()=>{
 let n=0,connected=true,r=null;
 const x=await drive({generation:async()=>connected?'one':'',identity:async()=>({main:'a',renderer:'b'}),
 catalog:async()=>r?[r]:[],run:async()=>{
  r={id:'00000000-0000-4000-8000-00000000000'+(++n),header:{transport:'ssh',command:next},
      state:'complete',committedBytes:96,pendingObservation:null};return {completion:'exit',bytes:96};},
 verifyPeer:async(i,closed)=>i===n&&closed===!connected,
 openUi:async()=>{throw Error('details must not run');},clearUi:async()=>{throw Error('details must not run');},
 async deleteOne(id){a.equal(id,r.id);r=null;return true;},settle:async()=>{},sample:async label=>({label}),
 disconnect:async()=>{connected=false;}},3,false);
 a.equal(x.verifiedBytes,288);a.equal(x.uiCleared,false);a.equal(x.samples.length,7);
});
const image='a'.repeat(64),asar='b'.repeat(64);
const testPair=()=>['match','exclude'].map(path=>({closure:{driverExit:0,noOwnedChildren:true},gui:{
 artifactSHA256:image,asarSHA256:asar,normalExit:true,mountReleased:true,chromiumSandboxEnabled:true,releaseAcceptance:false,
 timedSshEvidence:{workload:'persistent-preview-'+path,mode:'normal',shown:Array(3).fill(path==='match'),connectionGenerations:1,completedCaptures:3,verifiedBytes:288,
 uiCleared:false,storageCleared:true,retired:true,fullMemoryQualification:false,reviewedLimitsApplied:false,
 samples:['connected-empty','stored-1','storage-cleared-1','stored-2','storage-cleared-2','stored-3','storage-cleared-3']
  .map(label=>({label,pssBytes:3100,processCount:3,pssObserved:3,rolePssBytes:{main:1000,renderer:2000,helpers:100}}))}}}));
test('admits a short matched pair without qualification',()=>a.equal(auditPreviewPair(testPair(),{image,asar}).fullMemoryQualification,false));
for(const [name,change] of [
 ['different bytes',x=>x.gui.artifactSHA256='c'.repeat(64)],['incomplete exit',x=>x.closure.noOwnedChildren=false],
 ['partial PSS',x=>x.gui.timedSshEvidence.samples[0].pssObserved=2],
 ['missing role',x=>delete x.gui.timedSshEvidence.samples[1].rolePssBytes.renderer],
 ['misattributed role',x=>x.gui.timedSshEvidence.samples[2].rolePssBytes.main++],
 ['details retained',x=>x.gui.timedSshEvidence.uiCleared=true],
 ['partial lifecycle',x=>x.gui.timedSshEvidence.retired=false],
 ['wrong preview witness',x=>x.gui.timedSshEvidence.shown=[false,true,false]],
 ['crossed arms',x=>x.gui.timedSshEvidence.workload='persistent-preview-match'],
])test('refuses '+name,()=>{const p=testPair();change(p[1]);a.throws(()=>auditPreviewPair(p,{image,asar}));});

test('requires exact stdout/stderr list preview',()=>{const {assertPreviewText}=require('./short-preview-ui.cjs');const s='A'.repeat(64)+'\n[stderr]\n'+'B'.repeat(32);assertPreviewText(s);a.throws(()=>assertPreviewText(s+'x'));});
