import assert from 'node:assert/strict';
import test from 'node:test';
import {replayLinuxInstalledRuntimeProfile as replay} from '../scripts/lib/linux-installed-runtime-profile.mjs';
function fixture(){
    const c={version:'0.6.0',sourceCommit:'a'.repeat(40),sourceTree:'b'.repeat(40),runId:'123',runAttempt:'1'};
    const members=['app/AppRun','app/diagnostic-hub','app/resources/app.asar'].map((path,i)=>({path,bytes:20+i,sha256:String(i+1).repeat(64)}));
    const assets=['Diagnostic-Hub-linux-x64.AppImage','Diagnostic-Hub-linux-x64.tar.gz'].map((name,i)=>({name,bytes:500+i,sha256:String(i+4).repeat(64)}));
    const process={pid:12,uid:1001,startTicks:'11',ownedExecutable:true};
    return {e:{...c,assets,members}, p:{schemaVersion:1,kind:'linux-installed-runtime-profile',scope:'tar.gz-installed',...c,
        assets:structuredClone(assets),before:structuredClone(members),after:structuredClone(members),
        runtime:{platform:'linux',arch:'x64',version:c.version,packaged:true,executableMatched:true,asarMatched:true,electron:'42.0.1',chrome:'151.0.7500.1',node:'24.0.0',ssh2Entry:'node_modules/ssh2/lib/index.js',optionalSshCacheAbsent:true,packedSshPinsVerified:true},
        processBefore:{...process},processAfter:{...process},normalClose:{exitCode:0,signal:null},postCloseInstalledInventoryClear:true}};
}
test('exact synthetic named tar installation profile stays unqualified',()=>{
    const {e,p}=fixture(),r=replay(p,e);
    assert.equal(r.releaseAcceptance,false);assert.equal(r.appImageRuntimeObserved,false);assert.equal(r.loaderProvenance,'unverified');
});
test('refuse substituted identity, artifact, member, runtime, process, loader, close and scope',()=>{
    for(const mutate of [
        p=>{p.sourceCommit='c'.repeat(40)}, p=>{p.assets[0].sha256='0'.repeat(64)},
        p=>{p.before[1].bytes++},p=>{p.after[2].sha256='0'.repeat(64)},p=>{p.scope='appimage'},
        p=>{p.runtime.arch='arm64'},p=>{p.runtime.ssh2Entry=null},p=>{p.runtime.optionalSshCacheAbsent=false},
        p=>{p.processAfter.startTicks='12'},p=>{p.normalClose.signal='SIGTERM'},p=>{p.postCloseInstalledInventoryClear=false},
        p=>{p.runtime.unknown=true},p=>{p.runtime.chrome='151.0.0'}
    ]){const {e,p}=fixture();mutate(p);assert.throws(()=>replay(p,e))}
});
