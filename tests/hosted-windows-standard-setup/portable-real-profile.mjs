import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, open, realpath } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { snapshotOwnedProfile, PUBLIC_PORTABLE_SHA } from './portable-coexistence.mjs';
export const PUBLIC_PORTABLE_BYTES=102619027;
const hashes=/^[a-f0-9]{64}$/;
const h=x=>createHash('sha256').update(x).digest('hex');
async function file(root,name) {
    const absolute=path.join(root,name);
    assert.equal(await realpath(absolute),absolute);
    const a=await lstat(absolute,{bigint:true});
    assert(a.isFile()&&!a.isSymbolicLink()&&a.nlink===1n&&a.size>0n&&a.size<=256n*1024n);
    const handle=await open(absolute,'r');
    const stat=x=>[x.dev,x.ino,x.size,x.mtimeNs,x.ctimeNs];
    try {
        assert.deepEqual(stat(await handle.stat({bigint:true})),stat(a));
        const b=Buffer.alloc(Number(a.size)+1);
        const {bytesRead}=await handle.read(b,0,b.length,0);
        assert.equal(bytesRead,Number(a.size));
        assert.deepEqual(stat(await handle.stat({bigint:true})),stat(a));
        assert.deepEqual(stat(await lstat(absolute,{bigint:true})),stat(a));
        const raw=b.subarray(0,bytesRead);
        const parsed=JSON.parse(raw.toString('utf8'));
        assert(parsed&&!Array.isArray(parsed)&&Object.getPrototypeOf(parsed)===Object.prototype);
        return {digest:h(raw),topLevelKeys:Object.keys(parsed).length};
    }finally{await handle.close();}
}
export async function captureRealProfile(root) {
    assert(path.isAbsolute(root));assert.equal(await realpath(root),root);
    const start=await lstat(root,{bigint:true});
    assert(start.isDirectory()&&!start.isSymbolicLink());
    const aggregate=await snapshotOwnedProfile(root);
    const local=await file(root,'Local State');
    const preferences=await file(root,'Preferences');
    assert(local.topLevelKeys>0&&preferences.topLevelKeys>0);
    const end=await lstat(root,{bigint:true});
    assert.deepEqual([end.dev,end.ino,end.mtimeNs,end.ctimeNs],[start.dev,start.ino,start.mtimeNs,start.ctimeNs]);
    return {profileIdentity:h([String(start.dev),String(start.ino),root].join('\0')),aggregate,
        localStateSHA256:local.digest,preferencesSHA256:preferences.digest};
}
export function admitRealPreservation(before,after,next) {
    for(const r of [before,after]){
        assert.match(r.profileIdentity,hashes);
        assert.match(r.localStateSHA256,hashes);assert.match(r.preferencesSHA256,hashes);
        assert.match(r.aggregate.sha256,hashes);
        assert(r.aggregate.entries>2&&r.aggregate.entries<=1024&&r.aggregate.bytes>2&&r.aggregate.bytes<=64*1024**2);
    }
    assert.deepEqual(after,before);
    assert.match(next.profileIdentity,hashes);assert.notEqual(next.profileIdentity,before.profileIdentity);
    assert.equal(next.installationPolicy,'dedicated');
    assert.equal(next.portableHash,PUBLIC_PORTABLE_SHA);
    assert.equal(next.portableBytes,PUBLIC_PORTABLE_BYTES);
    for(const f of ['portableLaunchedStandard','portableClosed','setupLaunchedStandard','installedClosed','profilesDisjoint'])assert.equal(next[f],true);
    return {kind:'windows-real-portable-profile-preservation',oldProfilePreserved:true,newProfileSeparate:true,
        credentialsMigrated:false,setupUpgradeTested:false,rollbackTested:false,releaseAcceptance:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
    try {
        assert.equal(process.argv.length,4);assert.equal(process.argv[2],'--snapshot-real');
        console.log(JSON.stringify(await captureRealProfile(process.argv[3])));
    }catch{console.error('HUB_REAL_PORTABLE_PROFILE_REFUSED');process.exitCode=1;}
}
