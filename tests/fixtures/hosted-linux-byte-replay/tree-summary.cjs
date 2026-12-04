'use strict';
const a=require('node:assert/strict'),fs=require('node:fs');
const {stages}=require('./export-recovery-memory.cjs');
const os=['crashpad','hub-executable','unclassified','unreadable'];
const roles=['main','renderer','gpu','utility','zygote','sandbox-helper','pepper','pepper-broker','unclassified'];
function counts(raw,keys,n) {
    a.ok(raw&&Object.getPrototypeOf(raw)===Object.prototype);
    for(const key of Object.keys(raw)) {
        a.ok(keys.includes(key));
        a.ok(Number.isSafeInteger(raw[key])&&raw[key]>0&&raw[key]<=64);
    }
    a.equal(Object.values(raw).reduce((x,y)=>x+y,0),n);
    return Object.fromEntries(keys.filter(k=>Object.hasOwn(raw,k)).map(k=>[k,raw[k]]));
}
function project(gui,closure,digest) {
    a.match(digest,/^[0-9a-f]{64}$/);
    a.equal(gui.artifactSHA256,digest);
    a.equal(gui.normalExit,true);
    a.equal(gui.mountReleased,true);
    a.equal(gui.releaseAcceptance,false);
    a.equal(gui.fullMemoryQualification,false);
    a.equal(closure.noOwnedChildren,true);
    a.equal(closure.driverExit,0);
    a.equal(closure.releaseAcceptance,false);
    a.deepEqual(gui.treeComparison.map(r=>r.stage),stages);
    const rows=gui.treeComparison.map(r=>{
        a.equal(r.scope,'stable-owned-main-process-tree-at-two-observations');
        a.equal(r.transientProcessesFullyObserved,false);
        a.equal(r.fullMemoryQualification,false);
        const {sharedCount:shared,appOnlyCount:appOnly,osOnlyCount:osOnly}=r;
        for(const n of [shared,appOnly,osOnly]) a.ok(Number.isSafeInteger(n)&&n>=0&&n<=64);
        a.ok(shared>=2&&shared+appOnly<=64&&shared+osOnly<=64);
        const buckets=r.rss;
        a.deepEqual(Object.keys(buckets).sort(),['osOnlyRssBytes','rootedTreeRssBytes','sharedPagesMayBeCountedMoreThanOnce','sharedRssBytes'].sort());
        const {sharedRssBytes,osOnlyRssBytes,rootedTreeRssBytes}=buckets;
        for(const n of [sharedRssBytes,osOnlyRssBytes,rootedTreeRssBytes])
            a.ok(Number.isSafeInteger(n)&&n>=0&&n%(1024)===0);
        a.ok(sharedRssBytes>0&&(osOnly===0?osOnlyRssBytes===0:osOnlyRssBytes>0));
        a.equal(rootedTreeRssBytes,sharedRssBytes+osOnlyRssBytes);
        a.equal(buckets.sharedPagesMayBeCountedMoreThanOnce,true);
        return {stage:r.stage,shared,appOnly,osOnly,sharedRssBytes,osOnlyRssBytes,rootedTreeRssBytes,
            appRoles:counts(r.appOnlyRoles,roles,appOnly),
            osClasses:counts(r.osOnlyClasses,os,osOnly)};
    });
    return {schema:2,kind:'hub-linux-process-coverage-rss',appImageSha:digest,rows,sharedPagesMayBeCountedMoreThanOnce:true,
        transientProcessesFullyObserved:false,fullMemoryQualification:false};
}
function publish(result) {
    const columns=(raw)=>Object.entries(raw).map(([k,n])=>k+': '+n).join(', ')||'None';
    const markdown=['## Linux process coverage at seven export recovery checkpoints','',
        'Counts compare Electron with the rooted Linux process tree at each checkpoint. RSS is summed per process and can count shared pages more than once. Not a full memory qualification.','',
        '| Checkpoint | Shared | Electron only | Linux only | Electron-only roles | Linux-only categories | Shared RSS (MiB) | Linux-only RSS (MiB) | Rooted tree RSS (MiB) |',
        '|---|---:|---:|---:|---|---|---:|---:|---:|',
        ...result.rows.map(r=>`| ${r.stage} | ${r.shared} | ${r.appOnly} | ${r.osOnly} | ${columns(r.appRoles)} | ${columns(r.osClasses)} | ${(r.sharedRssBytes/1048576).toFixed(1)} | ${(r.osOnlyRssBytes/1048576).toFixed(1)} | ${(r.rootedTreeRssBytes/1048576).toFixed(1)} |`),''].join('\n');
    const data=JSON.stringify(result);
    a.ok(Buffer.byteLength(data)<=4096&&!/[\r\n%]/.test(data));
    return {markdown,notice:'::notice title=Hub Linux rooted process RSS::'+data};
}
function readBounded(file) {
    const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    try {
        const s=fs.fstatSync(fd);a.ok(s.isFile()&&s.size>0&&s.size<=512*1024);
        const data=fs.readFileSync(fd);a.equal(data.length,s.size);
        return JSON.parse(data);
    } finally {fs.closeSync(fd);}
}
if(require.main===module) {
    const [file,exit,digest]=process.argv.slice(2);
    const {markdown,notice}=publish(project(readBounded(file),readBounded(exit),digest));
    a.ok(process.env.GITHUB_STEP_SUMMARY);
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,markdown+'\n');
    console.log(notice);
}
module.exports={project,publish};
