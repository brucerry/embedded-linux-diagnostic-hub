'use strict';
const a=require('node:assert/strict'),test=require('node:test');
const {runArm,cycles,idleMs,slotMs,sampleBytes}=require('./paired-live.cjs');
const {contrast,publish}=require('./paired-summary.cjs'),{ASAR}=require('./gui.cjs');
const sha='a'.repeat(64),end={driverExit:0,noOwnedChildren:true,releaseAcceptance:false};
function measure(arm,overrides={}){
    let t=100;
    const rss=()=>({rootedTreeRssBytes:9*1048576,osOnlyRssBytes:1048576});
    const h={identity:async()=>[{pid:32,start:'1'},{pid:33,start:'2'}],quiescent:async()=>{t+=11},
        measure:async()=>({rss:rss(),pss:{kind:"observed",count:7,totalPssBytes:4*1048576},sharedCount:4,osOnlyCount:3,appOnlyCount:0}),
        cycle:async(i)=>{t+=175;return {captureId:String(i),sampleBytes,captureDeleted:true,
            priorExportUnchanged:true,refusedWithNoPartialFile:true,journalRestored:true,retryVerified:true,
            threeSavesVerified:true,cancelAcknowledged:true,noCancelledOutput:true,dialogInvocations:3,...overrides.proof}},...overrides.h};
    return runArm(arm,h,()=>t,async delay=>{t+=delay+(overrides.extra??0)});
}
const wrap=pairedRecovery=>({kind:'same-job-appimage-gui',artifactSHA256:sha,asarSHA256:ASAR,filesystem:'fuse',
    normalExit:true,chromiumSandboxEnabled:true,mountReleased:true,releaseAcceptance:false,
    fullMemoryQualification:false,pairedRecovery});
test('both arms measure real active/idle intervals and reject incomplete or unmatched work',async()=>{
    const r=await measure('export-recovery');
    a.deepEqual(r.rows.map(x=>x.elapsedSlotMs),[0,...Array(cycles).fill(slotMs)]);
    a.ok(r.rows.every(x=>x.elapsedIdleMs===idleMs));
    await a.rejects(measure('export-recovery',{proof:{retryVerified:false}}));
    await a.rejects(measure('successful-save-control',{proof:{threeSavesVerified:false}}));
    await a.rejects(measure('export-recovery',{proof:{dialogInvocations:2}}));
    await a.rejects(measure('successful-save-control',{proof:{captureId:'duplicate'}}));
    await a.rejects(measure('successful-save-control',{extra:3000}));
});
test('paired comparison requires two sessions, matching bytes, closure, and bounded timing',async()=>{
    const e=wrap(await measure('export-recovery')),c=wrap(await measure('successful-save-control'));
    e.pairedRecovery.rows[cycles].rootedRssBytes+=3*1048576;
    c.pairedRecovery.rows[cycles].rootedRssBytes+=1048576;
    const r=contrast(e,end,c,end,sha);
    a.equal(r.rows[cycles].differenceBytes,2*1048576);
    a.deepEqual(r.order,['successful-save-control','export-recovery']);
    a.deepEqual(r.pss.contrasts[cycles],[0,0,0]);
    e.pairedRecovery.rows[cycles].rootedPssBytes+=185344;
    a.deepEqual(contrast(e,end,c,end,sha).pss.contrasts[cycles],[185344,0,185344]);
    e.pairedRecovery.rows[cycles].rootedPssBytes=null;
    const incomplete=contrast(e,end,c,end,sha);
    a.deepEqual(incomplete.pssWindows,{export:6,control:7});a.equal(incomplete.pss,null);
    e.pairedRecovery.rows[cycles].rootedPssBytes=0;
    a.throws(()=>contrast(e,end,c,end,sha));
    e.pairedRecovery.rows[cycles].rootedPssBytes=4*1048576;
    a.ok(!publish(r).notice.includes(e.pairedRecovery.sessionNonce));
    a.throws(()=>contrast(e,end,c,{...end,noOwnedChildren:false},sha));
    for(const bad of [
        {...c,artifactSHA256:'b'.repeat(64)}, {...c,asarSHA256:'b'.repeat(64)}, e,
        {...c,pairedRecovery:{...c.pairedRecovery,sessionNonce:e.pairedRecovery.sessionNonce}},
        {...c,pairedRecovery:{...c.pairedRecovery,rows:c.pairedRecovery.rows.map((row,i)=>i===3?{...row,elapsedSlotMs:0}:row)}}
    ])a.throws(()=>contrast(e,end,bad,end,sha));
});

test('names exactly 18 distinct owned Save paths without crossing cycle boundaries',()=>{
    const {cycleNames}=require('./export-failure.cjs');
    const all=Array.from({length:6},(_,i)=>cycleNames(i+1)).flat();
    a.deepEqual(all,Array.from({length:18},(_,i)=>`capture-${i+1}.json`));
    for(const x of [0,7,1.5,'1',null])a.throws(()=>cycleNames(x));
});

test('Cancel is a distinct arm, with real completion evidence and descriptor checks required',async()=>{
    for(const key of ['cancelAcknowledged','noCancelledOutput','retryVerified','captureDeleted','priorExportUnchanged'])
        await a.rejects(measure('native-save-cancel',{proof:{[key]:false}}));
    await a.rejects(measure('native-save-cancel',{proof:{dialogInvocations:2}}));
    const empty={captureJournal:0,exportTemporary:0,exportOutput:0};
    const ownerEvidence=async()=>({roles:{main:empty,renderer:empty},source:'proc-fd-main-and-primary-renderer',
        scope:'settled-owned-journal-temporary-output',doesNotMeasureApplicationOwners:true,fullMemoryQualification:false});
    const e=wrap(await measure('native-save-cancel',{h:{ownerEvidence}}));
    const c=wrap(await measure('successful-save-control',{h:{ownerEvidence}}));
    a.throws(()=>contrast(e,end,c,end,sha,true));
    a.throws(()=>contrast(e,end,c,end,sha,false,'native-save-cancel'));
    const r=contrast(e,end,c,end,sha,true,'native-save-cancel');
    a.deepEqual(r.order,['successful-save-control','native-save-cancel']);
    a.equal(r.fullMemoryQualification,false);
    a.match(publish(r).txt,/native Save cancellation/);
    e.pairedRecovery.rows[1].settledExportDescriptors=null;
    a.throws(()=>contrast(e,end,c,end,sha,true,'native-save-cancel'));
});
test('CSV pair requires a verified CSV result and reserves JSON for the matched control',async()=>{
    await a.rejects(measure('native-save-csv',{proof:{format:'json'}}));
    await a.rejects(measure('native-save-csv',{proof:{format:'csv',threeSavesVerified:false}}));
    const csv=await measure('native-save-csv',{proof:{format:'csv'}});
    a.equal(csv.rows.length,cycles+1);
    a.throws(()=>contrast(wrap(csv),end,wrap(csv),end,sha,false,'native-save-csv'));
});

test('Markdown pair requires a verified Markdown result and reserves JSON for the matched control',async()=>{
    await a.rejects(measure('native-save-markdown',{proof:{format:'json'}}));
    await a.rejects(measure('native-save-markdown',{proof:{format:'markdown',threeSavesVerified:false}}));
    const md=await measure('native-save-markdown',{proof:{format:'markdown'}});
    a.equal(md.rows.length,cycles+1);
    a.throws(()=>contrast(wrap(md),end,wrap(md),end,sha,false,'native-save-markdown'));
});
