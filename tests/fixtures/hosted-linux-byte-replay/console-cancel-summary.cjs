'use strict';
const a=require('node:assert/strict'),{read}=require('./settled-summary.cjs');
const {ASAR}=require('./gui.cjs');
const {delayMs}=require('./console-cancel-cutoff.cjs');
function compare(control,controlExit,cancel,cancelExit,digest){
    a.match(digest,/^[0-9a-f]{64}$/);
    const tokens=new Set();
    for(const [arm,g,e] of [['control',control,controlExit],['cancel',cancel,cancelExit]]){
        a.equal(g.kind,'same-job-appimage-gui');a.equal(g.artifactSHA256,digest);a.equal(g.asarSHA256,ASAR);
        a.ok(['fuse','fuse.Diagnostic-Hub-linux-x64.AppImage'].includes(g.filesystem));
        for(const k of ['normalExit','chromiumSandboxEnabled','mountReleased'])a.equal(g[k],true);
        for(const k of ['releaseAcceptance','fullMemoryQualification'])a.equal(g[k],false);
        a.equal(e.releaseAcceptance,false);a.equal(e.driverExit,0);a.equal(e.noOwnedChildren,true);
        const c=g.consoleDiagnostic;
        a.equal(c.arm,arm);a.match(c.session,/^[0-9a-f]{32}$/);tokens.add(c.session);
        a.match(c.reportSHA,/^[0-9a-f]{64}$/);
        a.deepEqual(c.serverEvents,arm==='control'?['opened','first-ack','second-ack','closed']:['opened','first-ack','closed']);
        a.deepEqual(c.retainedReasons,Array(arm==='control'?2:1).fill('prompt-observed'));
        a.equal(c.transportFinal,arm==='control'?'completed':'cancelled');
        if(arm==='cancel'){
            const t=c.timeline;
            a.ok(t&&Object.values(t).every(Number.isSafeInteger));
            a.equal(t.secondEligibleEarliest,t.firstReceipt+delayMs);
            a.equal(t.secondEligibleLatest,t.delayObserved+delayMs);
            a.ok(t.firstReceipt<=t.delayObserved&&t.delayObserved<=t.cancelRequest&&
                t.cancelRequest<t.secondEligibleEarliest&&t.lastObserved>=t.secondEligibleLatest+1000);
        }else a.equal(c.timeline,undefined);
    }
    a.equal(tokens.size,2);
    return {kind:'native-linux-ssh-between-command-cancel',artifactSHA256:digest,asarSHA256:ASAR,
        commandsControl:2,commandsCancelled:1,retainedOutcomesVerified:true,normalExit:true,
        mountReleased:true,noOwnedChildren:true,releaseAcceptance:false,fullMemoryQualification:false};
}
if(require.main===module){
    const [c,ce,k,ke,d]=process.argv.slice(2);
    a.equal(process.argv.length,7);
    console.log('::notice title=Hub Linux native SSH Cancel::'+JSON.stringify(compare(read(c),read(ce),read(k),read(ke),d)));
}
module.exports={compare};
