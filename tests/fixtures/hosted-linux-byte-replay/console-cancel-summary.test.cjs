'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {compare}=require('./console-cancel-summary.cjs'),{ASAR}=require('./gui.cjs');
const d='a'.repeat(64), e={releaseAcceptance:false,driverExit:0,noOwnedChildren:true};
function g(arm){
    const control=arm==='control';
    return {kind:'same-job-appimage-gui',artifactSHA256:d,asarSHA256:ASAR,filesystem:'fuse',
        normalExit:true,mountReleased:true,chromiumSandboxEnabled:true,releaseAcceptance:false,fullMemoryQualification:false,
        consoleDiagnostic:{arm,session:(control?'b':'c').repeat(32),reportSHA:d,
            serverEvents:control?['opened','first-ack','second-ack','closed']:['opened','first-ack','closed'],
            retainedReasons:Array(control?2:1).fill('prompt-observed'),transportFinal:control?'completed':'cancelled',
            ...(control?{}:{timeline:{firstReceipt:1200,delayObserved:1400,cancelRequest:1500,
                secondEligibleEarliest:9200,secondEligibleLatest:9400,lastObserved:10400}})}};
}
test('exact package, separately owned arms, and independent clean shutdown',()=>a.equal(compare(g('control'),e,g('cancel'),e,d).commandsCancelled,1));
test('refuses missing independent worker retirement',()=>a.throws(()=>compare(g('control'),e,g('cancel'),{...e,noOwnedChildren:false},d)));
test('refuses stale session or early end of observation',()=>{const c=g('control'),k=g('cancel');k.consoleDiagnostic.session=c.consoleDiagnostic.session;a.throws(()=>compare(c,e,k,e,d));const latest=g('cancel');latest.consoleDiagnostic.timeline.lastObserved--;a.throws(()=>compare(c,e,latest,e,d));});
