import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat,open,realpath } from 'node:fs/promises';
import path from 'node:path';
const hash=/^[a-f0-9]{64}$/;
const oid=/^[a-f0-9]{40}$/;
const keys=(o,k)=>assert.deepEqual(Object.keys(o).sort(),[...k].sort());
const fields=['dev','ino','uid','mode','nlink','size','mtimeNs','ctimeNs'];
const same=(a,b)=>fields.forEach(k=>assert.equal(a[k],b[k]));
export async function pinAppImageNamedFile(file,name,max){
    assert.equal(await realpath(file),file);
    const a=await lstat(file,{bigint:true});
    assert.ok(a.isFile()&&!a.isSymbolicLink()&&a.nlink===1n&&a.uid===BigInt(process.getuid())&&a.size>0n&&a.size<=BigInt(max));
    const fd=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const h=createHash('sha256'),buf=Buffer.alloc(65536);
    try{
        same(a,await fd.stat({bigint:true}));
        let cursor=0;
        while(cursor<Number(a.size)){
            const {bytesRead}=await fd.read(buf,0,Math.min(buf.length,Number(a.size)-cursor),cursor);
            assert.ok(bytesRead>0);cursor+=bytesRead;h.update(buf.subarray(0,bytesRead));
        }
        assert.equal((await fd.read(buf,0,1,cursor)).bytesRead,0);
        same(a,await fd.stat({bigint:true}));same(a,await lstat(file,{bigint:true}));
        return {name,bytes:cursor,sha256:h.digest('hex')};
    }finally{await fd.close();}
}
export async function appImageRuntimePrivateRoot(root){
    assert.equal(await realpath(root),root);assert.ok(path.isAbsolute(root));
    const s=await lstat(root,{bigint:true});
    assert.ok(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===BigInt(process.getuid())&&(s.mode&0o077n)===0n);
    return root;
}
function ref(r,name,max){keys(r,['name','bytes','sha256']);assert.equal(r.name,name);assert.match(r.sha256,hash);assert.ok(Number.isSafeInteger(r.bytes)&&r.bytes>0&&r.bytes<=max);}
function context(e){
    assert.equal(e.version,'0.6.0');assert.match(e.sourceCommit,oid);assert.match(e.sourceTree,oid);
    assert.match(e.runId,/^[1-9][0-9]{0,31}$/);assert.equal(e.runAttempt,'1');
}
export function validateAppImageSelection(v,e){
    keys(v,['schemaVersion','kind','version','sourceCommit','sourceTree','runId','runAttempt','archive','members']);
    context(e);for(const k of ['version','sourceCommit','sourceTree','runId','runAttempt'])assert.equal(v[k],e[k]);
    assert.equal(v.schemaVersion,1);assert.equal(v.kind,'appimage-static-extraction-selection');
    ref(v.archive,'Diagnostic-Hub-linux-x64.AppImage',2*1024**3);
    assert.deepEqual(v.archive,e.archive);
    assert.equal(v.members.length,2);
    ref(v.members[0],'diagnostic-hub',512*1024**2);ref(v.members[1],'resources/app.asar',512*1024**2);
    assert.notEqual(v.members[0].sha256,v.members[1].sha256);
    return v;
}
export function replayAppImageRuntimeProfile(p,e){
    keys(p,['schemaVersion','kind','version','sourceCommit','sourceTree','runId','runAttempt','archive','metadata','membersBefore','membersAfter','runtime','ownedProcessBefore','ownedProcessAfter','close']);
    assert.equal(p.schemaVersion,1);assert.equal(p.kind,'appimage-runtime-profile');
    const selected=validateAppImageSelection(e.selection,e);
    for(const k of ['version','sourceCommit','sourceTree','runId','runAttempt'])assert.equal(p[k],e[k]);
    assert.equal(e.metadata.length,2);
    ref(e.metadata[0],'Diagnostic-Hub-linux-x64.AppImage.sha256',1024);
    ref(e.metadata[1],'linux-build-info.json',65536);
    assert.deepEqual(p.metadata,e.metadata);
    assert.deepEqual(p.archive,selected.archive);assert.deepEqual(p.membersBefore,selected.members);assert.deepEqual(p.membersAfter,selected.members);
    keys(p.runtime,['platform','arch','version','electron','node','chrome','packaged','sandboxSwitchAbsent','sandboxEnvironmentAbsent','imagePathMatched','profileMatched','ssh2Entry','optionalSshCacheAbsent','packedSshPinsVerified']);
    for(const [k,v] of Object.entries({platform:'linux',arch:'x64',version:e.version,electron:'44.5.1',packaged:true,sandboxSwitchAbsent:true,sandboxEnvironmentAbsent:true,imagePathMatched:true,profileMatched:true,ssh2Entry:'node_modules/ssh2/lib/index.js',optionalSshCacheAbsent:true,packedSshPinsVerified:true}))assert.equal(p.runtime[k],v);
    assert.match(p.runtime.node,/^24\.[0-9]{1,4}\.[0-9]{1,4}$/);assert.match(p.runtime.chrome,/^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,5}\.[0-9]{1,5}$/);
    for(const proc of [p.ownedProcessBefore,p.ownedProcessAfter]){
        keys(proc,['pid','ppid','childPid','startTicks','uid','exeMatched']);
        for(const k of ['pid','ppid','childPid','uid'])assert.ok(Number.isSafeInteger(proc[k])&&proc[k]>0);
        assert.ok(proc.pid===proc.childPid||proc.ppid===proc.childPid);assert.match(proc.startTicks,/^[1-9][0-9]{0,19}$/);assert.equal(proc.exeMatched,true);
    }
    assert.deepEqual(p.ownedProcessBefore,p.ownedProcessAfter);
    assert.deepEqual(p.close,{exit:{code:0,signal:null},close:{code:0,signal:null},quitRequests:1});
    return Object.freeze({kind:'appimage-runtime-profile-correlated-unqualified',sourceCommit:e.sourceCommit,sourceTree:e.sourceTree,
        runId:e.runId,runAttempt:e.runAttempt,issuerProvenance:'unverified',loaderProvenance:'unverified',tarInstalledRuntimeObserved:false,releaseAcceptance:false});
}
