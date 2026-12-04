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
        return {stage:r.stage,shared,appOnly,osOnly,
            appRoles:counts(r.appOnlyRoles,roles,appOnly),
            osClasses:counts(r.osOnlyClasses,os,osOnly)};
    });
    return {schema:1,kind:'hub-linux-process-coverage-counts',appImageSha:digest,rows,
        transientProcessesFullyObserved:false,fullMemoryQualification:false};
}
function publish(result) {
    const columns=(raw)=>Object.entries(raw).map(([k,n])=>k+': '+n).join(', ')||'None';
    const markdown=['## Linux process coverage at seven export recovery checkpoints','',
        'Counts compare Electron with the rooted Linux process tree at each checkpoint. Not a full memory qualification.','',
        '| Checkpoint | Shared | Electron only | Linux only | Electron-only roles | Linux-only categories |',
        '|---|---:|---:|---:|---|---|',
        ...result.rows.map(r=>`| ${r.stage} | ${r.shared} | ${r.appOnly} | ${r.osOnly} | ${columns(r.appRoles)} | ${columns(r.osClasses)} |`),''].join('\n');
    const data=JSON.stringify(result);
    a.ok(Buffer.byteLength(data)<=4096&&!/[\r\n%]/.test(data));
    return {markdown,notice:'::notice title=Hub Linux process coverage counts::'+data};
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
