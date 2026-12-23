import assert from 'node:assert/strict';
import test from 'node:test';
import {replayAppImageRuntimeProfile as replay} from '../scripts/lib/appimage-runtime-replay.mjs';
function fixture(){
    const c={version:'0.6.0',sourceCommit:'a'.repeat(40),sourceTree:'b'.repeat(40),runId:'123',runAttempt:'1'};
    const archive={name:'Diagnostic-Hub-linux-x64.AppImage',bytes:500,sha256:'1'.repeat(64)};
    const members=[{name:'diagnostic-hub',bytes:123,sha256:'2'.repeat(64)},{name:'resources/app.asar',bytes:456,sha256:'3'.repeat(64)}];
    const selection={schemaVersion:1,kind:'appimage-static-extraction-selection',...c,archive,members};
    const metadata=[{name:'Diagnostic-Hub-linux-x64.AppImage.sha256',bytes:100,sha256:'4'.repeat(64)},{name:'linux-build-info.json',bytes:400,sha256:'5'.repeat(64)}];
    const proc={pid:9,ppid:8,childPid:8,startTicks:'11',uid:1001,exeMatched:true};
    return {e:{...c,archive,selection,metadata},p:{schemaVersion:1,kind:'appimage-runtime-profile',...c,
        archive:{...archive},metadata:structuredClone(metadata),membersBefore:structuredClone(members),membersAfter:structuredClone(members),
        runtime:{platform:'linux',arch:'x64',version:'0.6.0',electron:'44.5.1',node:'24.1.1',chrome:'151.0.7500.1',packaged:true,sandboxSwitchAbsent:true,sandboxEnvironmentAbsent:true,imagePathMatched:true,profileMatched:true,ssh2Entry:'node_modules/ssh2/lib/index.js',optionalSshCacheAbsent:true,packedSshPinsVerified:true},ownedProcessBefore:{...proc},ownedProcessAfter:{...proc},
        close:{exit:{code:0,signal:null},close:{code:0,signal:null},quitRequests:1}}};
}
test('static and live named bytes correlate only in same AppImage scope',()=>{
    const {p,e}=fixture(),x=replay(p,e);assert.equal(x.releaseAcceptance,false);assert.equal(x.tarInstalledRuntimeObserved,false);assert.equal(x.loaderProvenance,'unverified');
});
test('refuse source/metadata/archive/member/ownership/loader/closure substitutions',()=>{
    for(const f of [
        p=>{p.sourceCommit='d'.repeat(40)},p=>{p.archive.bytes++},p=>{p.metadata[0].sha256='0'.repeat(64)},p=>{p.membersAfter[1].bytes++},
        p=>{p.runtime.sandboxEnvironmentAbsent=false},p=>{p.runtime.electron='42.0.1'},p=>{p.runtime.ssh2Entry=null},
        p=>{p.ownedProcessAfter.startTicks='12'},p=>{p.ownedProcessBefore.childPid=5},p=>{p.close.close.signal='SIGTERM'},p=>{p.close.quitRequests=2}
    ]){const {p,e}=fixture();f(p);assert.throws(()=>replay(p,e))}
});
