import a from 'node:assert/strict';
const source='f39aa271c60b974028c4fb8b7e96143fb8076f44';
const tree='410e22151e36349f50e4e1a063a6c5ca3b49366a';
const sha=/^[a-f0-9]{64}$/;
const fixed=(v,keys)=>a.deepEqual(Object.keys(v).sort(),keys.split(' ').sort());
const steps=['owned-install-verified','uninstaller-confirmed','owned-uninstaller-exited','post-removal-inventory'];
const presence=['payload','ownerRecord','uninstaller','startEntry','uninstallRegistration'];
const markerKeys=['profile','report','outsideSibling'];
const stableIds=['sidDigest','ownedRootDigest','installationIdDigest'];
// Observations only: this consumer does not run an uninstaller or assess other installer cases.
export function inspectRemove(inputs,expected){
    const x=structuredClone(inputs),e=structuredClone(expected);
    fixed(x,'schema kind binding installed removal closure');
    a.equal(x.schema,1);a.equal(x.kind,'windows-disposable-normal-removal');
    fixed(x.binding,'runId runAttempt sourceCommit sourceTree setupSha256 setupBytes');
    fixed(e,'runId runAttempt sourceCommit sourceTree setupSha256 setupBytes');
    a.deepEqual(x.binding,e);
    a.equal(e.sourceCommit,source);a.equal(e.sourceTree,tree);
    a.match(e.runId,/^[1-9][0-9]{0,19}$/);a.equal(e.runAttempt,'1');
    a.match(e.setupSha256,sha);
    a.ok(Number.isSafeInteger(e.setupBytes)&&e.setupBytes>0&&e.setupBytes<=512*1024**2);
    const {installed:b,removal:c,closure:d}=x;
    fixed(b,'sidDigest ownedRootDigest installationIdDigest token profileKind payloadCount uninstallerSha256 stage marks presence');
    fixed(c,'sidDigest ownedRootDigest installationIdDigest token launchedUninstallerSha256 interactiveMode confirmationScoped forcedTermination beforeBytesMatch stage marks absence');
    fixed(d,'parentObserved exitCode elapsedMs childSurvivors sameRootProcessesRemaining');
    a.equal(b.token,'standard-non-elevated');a.equal(c.token,b.token);
    a.equal(b.profileKind,'dedicated');
    for(const key of stableIds){a.match(b[key],sha);a.equal(c[key],b[key]);}
    a.ok(Number.isSafeInteger(b.payloadCount)&&b.payloadCount>0&&b.payloadCount<=512);
    a.match(b.uninstallerSha256,sha);a.equal(c.launchedUninstallerSha256,b.uninstallerSha256);
    a.equal(c.interactiveMode,'normal-confirmed');
    a.equal(c.confirmationScoped,true);a.equal(c.forcedTermination,false);a.equal(c.beforeBytesMatch,true);
    a.deepEqual(b.stage,[steps[0]]);a.deepEqual(c.stage,steps.slice(1));
    fixed(b.presence,presence.join(' '));fixed(c.absence,presence.join(' '));
    for(const key of presence){a.equal(b.presence[key],true);a.equal(c.absence[key],true);}
    fixed(b.marks,markerKeys.join(' '));fixed(c.marks,markerKeys.join(' '));
    for(const key of markerKeys){
        fixed(b.marks[key],'sha256 bytes');fixed(c.marks[key],'sha256 bytes');a.deepEqual(c.marks[key],b.marks[key]);
        a.match(b.marks[key].sha256,sha);a.ok(Number.isSafeInteger(b.marks[key].bytes)&&b.marks[key].bytes>0&&b.marks[key].bytes<=512);
    }
    a.equal(new Set(Object.values(b.marks).map(x=>x.sha256)).size,3);
    a.equal(d.parentObserved,true);a.equal(d.exitCode,0);
    a.ok(Number.isSafeInteger(d.elapsedMs)&&d.elapsedMs>0&&d.elapsedMs<=180000);
    a.equal(d.childSurvivors,0);a.equal(d.sameRootProcessesRemaining,0);
    return {schema:1,kind:'windows-disposable-normal-removal-projection',setupSha256:e.setupSha256,
        ordinaryConfirmation:true,standardAccount:true,verifiedPayloadEntries:b.payloadCount,retainedMarkers:3,independentClosure:true,
        nativeReleaseCaseCredit:false,releaseAcceptance:false};
}
