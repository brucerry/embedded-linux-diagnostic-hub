'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {ChildProcess}=require('node:child_process');
function identity(child,privateRoot){
    assert(child instanceof ChildProcess && child.exitCode===null && child.signalCode===null);
    const pid=child.pid;
    assert(Number.isInteger(pid)&&pid>1);
    const proc='/proc/'+pid;
    const fields=fs.readFileSync(proc+'/stat','utf8').split(') ').at(-1).trim().split(/\s+/);
    const exe=fs.readlinkSync(proc+'/exe'), mount=path.dirname(exe);
    assert.equal(Number(fields[1]),process.pid);
    assert.equal(fs.statSync(proc).uid,process.getuid());
    assert.equal(path.dirname(mount),privateRoot);
    assert(path.basename(mount).startsWith('.mount_'));
    assert.equal(path.basename(exe),'diagnostic-hub');
    assert.match(fields[19],/^\d+$/);
    return [pid,fields[19],exe];
}
function values(pid) {
    const out=execFileSync('/usr/bin/prlimit',['--pid',String(pid),'--fsize','--raw','--noheadings','--output','SOFT,HARD'],{encoding:'utf8',timeout:2000}).trim();
    assert.match(out,/^(unlimited|\d+) (unlimited|\d+)$/);
    return out.split(' ');
}
function adjust(pid,soft,hard){
    execFileSync('/usr/bin/prlimit',['--pid',String(pid),'--fsize='+soft+':'+hard],{timeout:2000});
    assert.deepEqual(values(pid),[soft,hard]);
}
async function withExportBudget(child,root,pinned,action) {
    assert.deepEqual(identity(child,root),pinned);
    const [pid]=pinned, [soft,hard]=values(pid), limit='65536';
    assert(soft==='unlimited'||Number(soft)>Number(limit));
    try {
        adjust(pid,limit,hard);
        assert.deepEqual(identity(child,root),pinned);
        return await action();
    } finally {
        if(child.exitCode===null&&child.signalCode===null){
            assert.deepEqual(identity(child,root),pinned);
            const [active,sameHard]=values(pid);
            assert.equal(sameHard,hard);
            assert(active===soft||active===limit);
            if(active!==soft)adjust(pid,soft,hard);
        }
    }
}
module.exports={identity,withExportBudget};
