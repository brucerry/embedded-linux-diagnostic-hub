'use strict';
const a=require('node:assert/strict'),fs=require('node:fs');
const {ASAR}=require('./gui.cjs');
const {checkWindow,cycles,idleMs,slotMs,sampleBytes}=require('./paired-live.cjs');
const {read}=require('./settled-summary.cjs');
function project(g,closure,arm,digest,requireFd){
    a.match(digest,/^[0-9a-f]{64}$/);
    a.equal(g.kind,'same-job-appimage-gui');
    a.equal(g.artifactSHA256,digest);a.equal(g.asarSHA256,ASAR);
    a.ok(['fuse','fuse.Diagnostic-Hub-linux-x64.AppImage'].includes(g.filesystem));
    for(const k of ['normalExit','chromiumSandboxEnabled','mountReleased'])a.equal(g[k],true);
    a.equal(g.releaseAcceptance,false);a.equal(g.fullMemoryQualification,false);
    a.equal(closure.releaseAcceptance,false);a.equal(closure.driverExit,0);a.equal(closure.noOwnedChildren,true);
    const s=g.pairedRecovery;
    a.equal(s.arm,arm);a.match(s.sessionNonce,/^[0-9a-f]{32}$/);a.equal(s.sameMainAndRenderer,true);
    a.deepEqual(s.configuration,{cycles,idleMs,slotMs,sampleBytes});
    a.equal(s.rows.length,cycles+1);
    if(requireFd) {
        const {assertSettledOwnerReceipt}=require('./export-fd-ownership.cjs');
        for(const r of s.rows)assertSettledOwnerReceipt(r.settledExportDescriptors);
    }
    const rows=s.rows.map(({ordinal,elapsedSlotMs,elapsedIdleMs,rootedRssBytes,osOnlyRssBytes,sharedCount,osOnlyCount,appOnlyCount,rootedPssBytes},i)=>{
        a.equal(ordinal,i);checkWindow(elapsedIdleMs,idleMs);
        if(i)checkWindow(elapsedSlotMs,slotMs);else a.equal(elapsedSlotMs,0);
        for(const n of [sharedCount,osOnlyCount,appOnlyCount])a.ok(Number.isInteger(n)&&n>=0&&n<=64);
        a.ok(sharedCount>=2&&sharedCount+osOnlyCount<=64&&sharedCount+appOnlyCount<=64);
        for(const n of [rootedRssBytes,osOnlyRssBytes])a.ok(Number.isSafeInteger(n)&&n>=0&&n%1024===0);
        a.ok(rootedRssBytes>osOnlyRssBytes);a.equal(osOnlyRssBytes===0,osOnlyCount===0);
        a.ok(rootedPssBytes===null||(Number.isSafeInteger(rootedPssBytes)&&rootedPssBytes>0&&rootedPssBytes%1024===0));
        return {ordinal,elapsedSlotMs,elapsedIdleMs,rootedRssBytes,osOnlyRssBytes,sharedCount,osOnlyCount,appOnlyCount,rootedPssBytes};
    });
    return {id:s.sessionNonce,rows};
}
function contrast(exportGui,exportExit,controlGui,controlExit,digest,requireFd=false,workload='export-recovery'){
    a.equal(typeof requireFd,'boolean');
    a.ok(['export-recovery','native-save-cancel','native-save-csv','native-save-markdown'].includes(workload));
    if(workload!=='export-recovery') a.equal(requireFd,true);
    const e=project(exportGui,exportExit,workload,digest,requireFd);
    const c=project(controlGui,controlExit,'successful-save-control',digest,requireFd);
    a.notEqual(e.id,c.id);
    const pssWindows={export:e.rows.filter(x=>x.rootedPssBytes!==null).length,
        control:c.rows.filter(x=>x.rootedPssBytes!==null).length};
    const pssComplete=pssWindows.export===cycles+1&&pssWindows.control===cycles+1;
    const pss=pssComplete?{exportBaselineBytes:e.rows[0].rootedPssBytes,controlBaselineBytes:c.rows[0].rootedPssBytes,
        contrasts:e.rows.map((x,i)=>{
            const exportDelta=x.rootedPssBytes-e.rows[0].rootedPssBytes,controlDelta=c.rows[i].rootedPssBytes-c.rows[0].rootedPssBytes;
            return [exportDelta,controlDelta,exportDelta-controlDelta];
        })}:null;
    const rows=e.rows.map((x,i)=>{
        const y=c.rows[i],de=x.rootedRssBytes-e.rows[0].rootedRssBytes,dc=y.rootedRssBytes-c.rows[0].rootedRssBytes;
        return {cycle:i,exportDeltaBytes:de,controlDeltaBytes:dc,differenceBytes:de-dc,
            exportSlotMs:x.elapsedSlotMs,controlSlotMs:y.elapsedSlotMs,
            exportIdleMs:x.elapsedIdleMs,controlIdleMs:y.elapsedIdleMs};
    });
    return {schema:3,kind:'hub-linux-matched-save-memory',dialogsPerCycle:3,order:['successful-save-control',workload],pssWindows,pss,appImageSha:digest,asarSha:ASAR,cycles,idleMs,slotMs,sampleBytes,
        exportBaselineBytes:e.rows[0].rootedRssBytes,controlBaselineBytes:c.rows[0].rootedRssBytes,rows,
        sharedPagesMayBeCountedMoreThanOnce:true,repeatabilityEstablished:false,fullMemoryQualification:false,
        ...(requireFd?{settledExportDescriptors:{scope:'main-and-primary-renderer-only',pairedWindowsEach:cycles+1}}:{})};
}
function publish(r){
    const m=n=>(n/1048576).toFixed(1);
    const buf=JSON.stringify(r);a.ok(Buffer.byteLength(buf)<=4096&&!/[\r\n%]/.test(buf));
    const label=r.order[1]==='native-save-cancel'?'native Save cancellation':r.order[1]==='native-save-csv'?'CSV Save':r.order[1]==='native-save-markdown'?'Markdown Save':'export recovery';
    const txt=[`## Linux ${label} vs successful Save control`,'',
         'Six same-byte cycles per independent session, successful Save first, with three native Save dialogs per arm, with 45-second workload slots and 20 seconds of settled idle.',
        r.pss?'Complete-tree proportional memory (PSS) at every window.':
            'Complete-tree PSS unavailable for at least one window; no partial PSS contrast reported.',
        'RSS can count shared pages more than once. One pair does not prove repeatability, a leak, or release acceptance.','',
        '| Cycle | Export vs baseline (MiB) | Control vs baseline (MiB) | Difference (MiB) |',
        '|---:|---:|---:|---:|',...r.rows.map(x=>`| ${x.cycle} | ${m(x.exportDeltaBytes)} | ${m(x.controlDeltaBytes)} | ${m(x.differenceBytes)} |`),''].join('\n');
    return {txt,notice:'::notice title=Hub Linux matched save memory::'+buf};
}
if(require.main===module){
    const [eg,ee,cg,ce,sha,fd,workload]=process.argv.slice(2);
    a.ok(fd===undefined||fd==='--require-settled-fd');
    const out=publish(contrast(read(eg),read(ee),read(cg),read(ce),sha,fd==='--require-settled-fd',workload));
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,out.txt+'\n');console.log(out.notice);
}
module.exports={contrast,publish};
