'use strict';
const a=require('node:assert/strict'),f=require('node:fs');
const {validateSamples}=require('./settled-recovery.cjs');
function project(gui,closure,digest) {
    a.match(digest,/^[0-9a-f]{64}$/);a.equal(gui.artifactSHA256,digest);
    for(const v of [gui.normalExit,gui.mountReleased,closure.noOwnedChildren])a.equal(v,true);
    a.equal(closure.driverExit,0);
    for(const r of [closure,gui])a.equal(r.releaseAcceptance,false);
    const proof=gui.settledRecovery;
    a.equal(proof.kind,'packaged-settled-export-recovery');
    a.equal(proof.sameMainAndRenderer,true);a.equal(proof.sharedPagesMayBeCountedMoreThanOnce,true);
    for(const k of ['reviewedLimitsApplied','fullMemoryQualification','transientProcessesFullyObserved'])a.equal(proof[k],false);
    const rows=validateSamples(proof.rows).map(({ordinal,idleMs,sharedCount,appOnlyCount,osOnlyCount,sharedRssBytes,osOnlyRssBytes,rootedTreeRssBytes})=>
        ({ordinal,idleMs,sharedCount,appOnlyCount,osOnlyCount,sharedRssBytes,osOnlyRssBytes,rootedTreeRssBytes}));
    return {schema:1,kind:'hub-linux-settled-export-rss',appImageSha:digest,rows,sharedPagesMayBeCountedMoreThanOnce:true,
        sameMainAndRenderer:true,reviewedLimitsApplied:false,fullMemoryQualification:false};
}
function publish(r) {
    const m=n=>(n/1048576).toFixed(1);
    const txt=['## Linux export recovery resident memory after idle','',
        'Each point follows a fixed 10-second idle interval. RSS sums can count shared pages more than once.',
        'This is not the full memory soak and has no reviewed limits.','',
        '| Cycle | Idle (ms) | Rooted RSS (MiB) | Linux-only RSS (MiB) |',
        '|---:|---:|---:|---:|',
        ...r.rows.map(o=>`| ${o.ordinal} | ${o.idleMs} | ${m(o.rootedTreeRssBytes)} | ${m(o.osOnlyRssBytes)} |`),''].join('\n');
    const json=JSON.stringify(r);a.ok(Buffer.byteLength(json)<=4096&&!/[\r\n%]/.test(json));
    return {txt,notice:'::notice title=Hub Linux settled export RSS::'+json};
}
function read(p) {
    const fd=f.openSync(p,f.constants.O_RDONLY|f.constants.O_NOFOLLOW|f.constants.O_NONBLOCK);
    try{
        const s=f.fstatSync(fd);a.ok(s.isFile()&&s.size>0&&s.size<=512*1024);
        const data=Buffer.alloc(s.size+1);a.equal(f.readSync(fd,data,0,data.length,0),s.size);
        a.equal(f.fstatSync(fd).size,s.size);return JSON.parse(data.subarray(0,s.size).toString('utf8'));
    } finally {f.closeSync(fd);}
}
if(require.main===module){
    const [gui,exit,sha]=process.argv.slice(2);
    const out=publish(project(read(gui),read(exit),sha));a.ok(process.env.GITHUB_STEP_SUMMARY);
    f.appendFileSync(process.env.GITHUB_STEP_SUMMARY,out.txt+'\n');console.log(out.notice);
}
module.exports={project,publish,read};
