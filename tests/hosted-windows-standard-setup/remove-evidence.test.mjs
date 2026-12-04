import a from 'node:assert/strict';
import test from 'node:test';
import {inspectRemove} from './remove-evidence.mjs';
const sha=c=>c.repeat(64);
const x=()=>{
 const binding={runId:'1',runAttempt:'1',sourceCommit:'f39aa271c60b974028c4fb8b7e96143fb8076f44',sourceTree:'410e22151e36349f50e4e1a063a6c5ca3b49366a',setupSha256:sha('a'),setupBytes:125000000};
 const ids={sidDigest:sha('b'),ownedRootDigest:sha('c'),installationIdDigest:sha('d'),token:'standard-non-elevated'};
 const presence={payload:true,ownerRecord:true,uninstaller:true,startEntry:true,uninstallRegistration:true};
 const marks={profile:{sha256:sha('e'),bytes:48},report:{sha256:sha('f'),bytes:48},outsideSibling:{sha256:sha('0'),bytes:48}};
 return {schema:1,kind:'windows-disposable-normal-removal',binding,
   installed:{...ids,profileKind:'dedicated',payloadCount:74,uninstallerSha256:sha('1'),stage:['owned-install-verified'],marks:structuredClone(marks),presence},
   removal:{...ids,launchedUninstallerSha256:sha('1'),interactiveMode:'normal-confirmed',confirmationScoped:true,forcedTermination:false,beforeBytesMatch:true,
     stage:['uninstaller-confirmed','owned-uninstaller-exited','post-removal-inventory'],marks:structuredClone(marks),absence:{...presence}},
   closure:{parentObserved:true,exitCode:0,elapsedMs:2503,childSurvivors:0,sameRootProcessesRemaining:0}};
};
test('projects a bounded removal observation without giving release credit',()=>{
 const a0=x();const r=inspectRemove(a0,a0.binding);
 a.equal(r.retainedMarkers,3);a.equal(r.releaseAcceptance,false);
 a.ok(!JSON.stringify(r).includes(a0.installed.sidDigest));
});
test('refuses missing or contradictory native operation witnesses',()=>{
 const checks=[
 v=>v.binding.runId='2',v=>v.binding.setupBytes=15,v=>v.removal.ownedRootDigest=sha('4'),
 v=>v.removal.token='administrator',v=>v.removal.launchedUninstallerSha256=sha('2'),
 v=>v.removal.interactiveMode='silent',v=>v.removal.confirmationScoped=false,v=>v.removal.forcedTermination=true,
 v=>v.removal.stage.reverse(),v=>v.removal.marks.report.sha256=sha('3'),v=>v.removal.marks.outsideSibling.bytes=0,
 v=>v.removal.absence.ownerRecord=null,v=>v.installed.presence.startEntry=false,
 v=>v.closure.parentObserved=false,v=>v.closure.childSurvivors=1,v=>v.closure.sameRootProcessesRemaining=1,
 v=>v.removal.unrelatedPath='never allow raw path',
 ];
 for(const mutate of checks){
 const v=x(),e=structuredClone(v.binding);mutate(v);a.throws(()=>inspectRemove(v,e));
 }
});
