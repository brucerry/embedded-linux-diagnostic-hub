'use strict';
const a=require('node:assert/strict'),test=require('node:test');
const {held,audit,phases}=require('./live-graph-viewer.cjs');
const snapshot=()=>({catalog:[{id:'example',header:{command:'hub-fixture-rearm-new',transport:'ssh'},state:'active',committedBytes:0,committedFrames:0,observations:0,observedBytes:null,finalizedAt:null,pendingObservation:null}],
    generation:'owned',owner:{main:'1@1',renderer:'2@2',mainNavigation:0},channel:1,workers:0});
test('requires a live capture and rejects extra owners, navigation, bytes and workers',()=>{
    a.equal(held(snapshot()).capture,'example');
    for(const change of [
        s=>s.catalog.push(s.catalog[0]),s=>s.catalog[0].state='complete',
        s=>s.catalog[0].committedBytes++,s=>s.catalog[0].observedBytes=0,
        s=>s.catalog[0].committedFrames++,s=>s.catalog[0].observations++,s=>s.catalog[0].finalizedAt='bad',
        s=>s.owner.mainNavigation++,s=>s.generation='',s=>s.channel=0,s=>s.workers++,
    ]){const s=snapshot();change(s);a.throws(()=>held(s));}
});
const digests={image:'a'.repeat(64),asar:'b'.repeat(64)};
const receipt=()=>({gui:{artifactSHA256:digests.image,asarSHA256:digests.asar,normalExit:true,
    mountReleased:true,chromiumSandboxEnabled:true,releaseAcceptance:false,timedSshEvidence:{
        workload:'persistent-viewer-live',mode:'normal',completedCaptures:1,verifiedBytes:96,workerStarts:0,
        closes:['button','escape'],viewStable:true,heldSameCapture:true,focusRestored:true,storageCleared:true,
        retired:true,fullMemoryQualification:false,samples:phases.map(label=>({
            label,rolePssBytes:{main:10,renderer:20,helpers:30},pssBytes:60,processCount:3,pssObserved:3,
        })),
    }},closure:{noOwnedChildren:true,driverExit:0}});
test('bounded receipt is not qualification and refuses incomplete teardown or incomplete measurement',()=>{
    a.equal(audit(receipt(),digests).releaseQualified,false);
    for(const change of [r=>r.closure.noOwnedChildren=false,r=>r.gui.mountReleased=false,
        r=>r.gui.timedSshEvidence.focusRestored=false,r=>r.gui.timedSshEvidence.samples.pop(),
        r=>r.gui.timedSshEvidence.samples[0].pssBytes--,r=>r.gui.artifactSHA256=digests.asar,
        r=>r.gui.timedSshEvidence.fullMemoryQualification=true]){
        const r=receipt();change(r);a.throws(()=>audit(r,digests));
    }
});
