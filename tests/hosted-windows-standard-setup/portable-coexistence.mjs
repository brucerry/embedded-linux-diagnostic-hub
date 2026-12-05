import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import { createHash } from 'node:crypto';
import { lstat, open, readdir, realpath } from 'node:fs/promises';

export const PUBLIC_PORTABLE_SHA='e8efaf74152a8d116e180a0f7c3ea8abe24658801e5210db01728240895c2224';
const hash=/^[a-f0-9]{64}$/;
const fields=(x,keys)=>assert.deepEqual(Object.keys(x).sort(),keys.split(' ').sort());
const stable=(a,b)=>assert.deepEqual([a.dev,a.ino,a.size,a.mtimeNs,a.ctimeNs],[b.dev,b.ino,b.size,b.mtimeNs,b.ctimeNs]);

export async function snapshotOwnedProfile(profile) {
    assert(path.isAbsolute(profile));
    assert.equal(await realpath(profile),profile);
    const entries=[];
    let total=0;
    async function scan(dir, depth=0) {
        assert(depth<=10);
        const before=await lstat(dir,{bigint:true});
        assert(before.isDirectory()&&!before.isSymbolicLink());
        const names=(await readdir(dir)).sort();
        for(const name of names) {
            assert(/^[A-Za-z0-9_. -]{1,120}$/.test(name)&&name!=='.'&&name!=='..');
            assert(entries.length<1024);
            const file=path.join(dir,name), rel=path.relative(profile,file).split(path.sep).join('/');
            const info=await lstat(file,{bigint:true});
            assert.equal(await realpath(file),file);
            if(info.isDirectory()) {
                entries.push([rel,'dir']);
                await scan(file,depth+1);
            } else {
                assert(info.isFile()&&!info.isSymbolicLink()&&info.nlink===1n);
                const len=Number(info.size); assert(len>=0&&len<=8*1024**2);
                total+=len; assert(total<=64*1024**2);
                const fd=await open(file,'r');
                try {
                    stable(info,await fd.stat({bigint:true}));
                    const bytes=Buffer.alloc(len+1);
                    const {bytesRead}=await fd.read(bytes,0,len+1,0);
                    assert.equal(bytesRead,len);
                    stable(info,await fd.stat({bigint:true})); stable(info,await lstat(file,{bigint:true}));
                    entries.push([rel,'file',len,createHash('sha256').update(bytes.subarray(0,len)).digest('hex')]);
                } finally { await fd.close(); }
            }
        }
        stable(before,await lstat(dir,{bigint:true}));
        assert.deepEqual((await readdir(dir)).sort(),names);
    }
    await scan(profile);
    assert(entries.some(e=>e[1]==='file'));
    return {entries:entries.length,bytes:total,sha256:createHash('sha256').update(JSON.stringify(entries)).digest('hex')};
}

export function admitCoexistence(e,expected) {
    fields(e,'accountSHA256 source setupSHA256 payloadManifestSHA256 prior next');
    fields(expected,'accountSHA256 source setupSHA256 payloadManifestSHA256');
    for(const k of ['accountSHA256','setupSHA256','payloadManifestSHA256']) {
        assert.match(expected[k],hash); assert.equal(e[k],expected[k]);
    }
    assert.match(expected.source,/^[a-f0-9]{40}$/); assert.equal(e.source,expected.source);
    const {prior:p,next:n}=e;
    fields(p,'version executableBefore executableAfter profileIdentity before after evidence launchedStandard normalExit');
    fields(n,'version installedAppSHA256 profileIdentity installedStandard launchedStandard normalExit profilesDisjoint');
    assert.equal(p.version,'0.5.2'); assert.equal(n.version,'0.6.0');
    assert.equal(p.executableBefore,PUBLIC_PORTABLE_SHA); assert.equal(p.executableAfter,PUBLIC_PORTABLE_SHA);
    assert.match(n.installedAppSHA256,hash); assert.notEqual(n.installedAppSHA256,PUBLIC_PORTABLE_SHA);
    assert.match(p.profileIdentity,hash); assert.match(n.profileIdentity,hash); assert.notEqual(p.profileIdentity,n.profileIdentity);
    for(const row of [p.before,p.after]) {
        fields(row,'entries bytes sha256');
        assert(Number.isInteger(row.entries)&&row.entries>0&&row.entries<=1024);
        assert(Number.isInteger(row.bytes)&&row.bytes>=0&&row.bytes<=64*1024**2);
        assert.match(row.sha256,hash);
    }
    assert.deepEqual(p.before,p.after);
    for(const k of ['installedStandard','launchedStandard','normalExit','profilesDisjoint']) assert.equal(n[k],true);
    assert(['launched-verified-portable','seeded-fixture'].includes(p.evidence));
    const native=p.evidence==='launched-verified-portable';
    assert.equal(p.launchedStandard,native); assert.equal(p.normalExit,native);
    return {kind:'windows-portable-setup-coexistence',priorVersion:p.version,setupVersion:n.version,priorPortableSHA256:PUBLIC_PORTABLE_SHA,
        oldProfileBytesUnchanged:true,priorEvidence:p.evidence,setupUpgradeTested:false,rollbackTested:false,releaseAcceptance:false};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
    try {
        assert.equal(process.argv.length,4);
        assert.equal(process.argv[2],'--profile-snapshot');
        console.log(JSON.stringify(await snapshotOwnedProfile(process.argv[3])));
    } catch {
        console.error('HUB_PORTABLE_PROFILE_SNAPSHOT_REFUSED');
        process.exitCode=1;
    }
}
