import assert from 'node:assert/strict';
const members=['app/AppRun','app/diagnostic-hub','app/resources/app.asar'];
const assets=['Diagnostic-Hub-linux-x64.AppImage','Diagnostic-Hub-linux-x64.tar.gz'];
const sha=/^[a-f0-9]{64}$/;
const oid=/^[a-f0-9]{40}$/;
const keys=(o,k)=>assert.deepEqual(Object.keys(o).sort(),[...k].sort());
function pins(rows,names,key,max){
    assert.ok(Array.isArray(rows));assert.deepEqual(rows.map(r=>r[key]),names);
    for(const row of rows){
        keys(row,[key,'bytes','sha256']);assert.match(row.sha256,sha);
        assert.ok(Number.isSafeInteger(row.bytes)&&row.bytes>0&&row.bytes<=max);
    }
}
function processIdentity(p){
    keys(p,['pid','uid','startTicks','ownedExecutable']);
    assert.ok(Number.isSafeInteger(p.pid)&&p.pid>0&&Number.isSafeInteger(p.uid)&&p.uid>0);
    assert.match(p.startTicks,/^[0-9]{1,32}$/);assert.equal(p.ownedExecutable,true);
}
/** Correlation only; no source issuer or loaded mapping attestation. */
export function replayLinuxInstalledRuntimeProfile(value,expected){
    const p=structuredClone(value),e=structuredClone(expected);
    keys(e,['version','sourceCommit','sourceTree','runId','runAttempt','assets','members']);
    keys(p,['schemaVersion','kind','scope','version','sourceCommit','sourceTree','runId','runAttempt','assets','before','after','runtime','processBefore','processAfter','normalClose','postCloseInstalledInventoryClear']);
    assert.equal(p.schemaVersion,1);assert.equal(p.kind,'linux-installed-runtime-profile');
    assert.equal(p.scope,'tar.gz-installed');assert.equal(e.version,'0.6.0');
    for(const k of ['version','sourceCommit','sourceTree','runId','runAttempt'])assert.equal(p[k],e[k]);
    assert.match(p.sourceCommit,oid);assert.match(p.sourceTree,oid);assert.match(p.runId,/^[1-9][0-9]{0,31}$/);assert.equal(p.runAttempt,'1');
    pins(e.assets,assets,'name',2*1024**3);pins(e.members,members,'path',512*1024**2);
    assert.deepEqual(p.assets,e.assets);assert.deepEqual(p.before,e.members);assert.deepEqual(p.after,e.members);
    assert.equal(new Set(e.members.map(x=>x.sha256)).size,3);
    keys(p.runtime,['platform','arch','version','packaged','executableMatched','asarMatched','electron','chrome','node','ssh2Entry','optionalSshCacheAbsent','packedSshPinsVerified']);
    for(const [k,v] of Object.entries({platform:'linux',arch:'x64',version:e.version,packaged:true,executableMatched:true,asarMatched:true,ssh2Entry:'node_modules/ssh2/lib/index.js',optionalSshCacheAbsent:true,packedSshPinsVerified:true}))assert.equal(p.runtime[k],v);
    assert.match(p.runtime.electron,/^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$/);
    assert.match(p.runtime.chrome,/^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,5}\.[0-9]{1,5}$/);
    assert.match(p.runtime.node,/^24\.[0-9]{1,4}\.[0-9]{1,4}$/);
    processIdentity(p.processBefore);processIdentity(p.processAfter);
    assert.deepEqual(p.processAfter,p.processBefore);
    assert.deepEqual(p.normalClose,{exitCode:0,signal:null});assert.equal(p.postCloseInstalledInventoryClear,true);
    return Object.freeze({kind:'linux-installed-runtime-profile-correlated-unqualified',scope:p.scope,
        sourceCommit:p.sourceCommit,sourceTree:p.sourceTree,runId:p.runId,runAttempt:p.runAttempt,
        issuerProvenance:'unverified',loaderProvenance:'unverified',appImageRuntimeObserved:false,releaseAcceptance:false});
}
