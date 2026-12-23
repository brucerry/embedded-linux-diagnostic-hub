import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import path from 'node:path';
import { readBoundedReceiptBytes } from './bounded-receipt-json.mjs';
import { macAsset, macManifest } from './macos-release.mjs';
import { readStagedMacRuntimeBinding, requiresStagedMacRuntimeBinding } from './staged-mac-runtime.mjs';
import { laneFiles, validateArtifactRecords, validateCases, validateRetainedRuntimeIdentity } from './staged-artifact-gate.mjs';

// Diagnostic correlation only. It creates no trusted issuer or qualification.
const digest = b => createHash('sha256').update(b).digest('hex');
const hash=/^[a-f0-9]{64}$/;
const limit=64*1024;
const contextFields=['version','sourceCommit','sourceTree','lane','runId','runAttempt'];
function context(r,e){for(const k of contextFields)assert.equal(r[k],e[k]);}
function strictKeys(r,names){assert.deepEqual(Object.keys(r).sort(),[...names].sort());}
function uniqueRef(rows,field,name,max=Number.MAX_SAFE_INTEGER){
    assert.ok(Array.isArray(rows));const hits=rows.filter(r=>r[field]===name);assert.equal(hits.length,1);
    const r=hits[0];strictKeys(r,[field,'bytes','sha256']);assert.ok(Number.isSafeInteger(r.bytes)&&r.bytes>0&&r.bytes<=max);assert.match(r.sha256,hash);return r;
}
function ownRef(cases,id,name,max){
    assert.ok(Array.isArray(cases));const selected=cases.filter(c=>c.id===id);assert.equal(selected.length,1);
    const c=selected[0];const ref=uniqueRef(c.evidence,'path',name,max);
    const all=cases.flatMap(row=>{assert.ok(Array.isArray(row.evidence));return row.evidence;});
    assert.equal(all.filter(r=>r.path===ref.path).length,1);
    assert.equal(all.filter(r=>r.sha256===ref.sha256).length,1);
    return ref;
}
async function inside(root,name){
    // Independently selected private, immutable directory roots remain a prerequisite.
    // These canonical checks + descriptor metadata do not retain ancestor handles.
    assert.ok(typeof root==='string'&&path.isAbsolute(root)&&path.normalize(root)===root);
    const base=await realpath(root);assert.equal(base,root,'Aliased evidence root.');
    const file=path.join(base,...name.split('/'));assert.equal(await realpath(file),file);return file;
}
async function pinnedJSON(root,ref,max){const bytes=await readBoundedReceiptBytes(await inside(root,ref.path),max);assert.equal(bytes.length,ref.bytes);assert.equal(digest(bytes),ref.sha256);
    const s=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes),v=JSON.parse(s);
    assert.ok([JSON.stringify(v),JSON.stringify(v)+'\n',JSON.stringify(v,null,2)+'\n'].includes(s),'Noncanonical retained JSON.');return v;}
async function verifyArchive(root,ref){
    // Do not allocate the ZIP into memory or read past its independently chosen length.
    assert.ok(ref.bytes<=4*1024*1024*1024);const file=await inside(root,ref.name),a=await lstat(file,{bigint:true});
    assert.ok(a.isFile()&&!a.isSymbolicLink()&&a.nlink===1n&&a.size===BigInt(ref.bytes));
    const fields=['dev','ino','mode','nlink','size','mtimeNs','ctimeNs'];const same=b=>{for(const k of fields)assert.equal(b[k],a[k]);};
    const fd=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
    try{same(await fd.stat({bigint:true}));const buf=Buffer.alloc(65536),h=createHash('sha256');let n=0;
        while(n<ref.bytes){const {bytesRead}=await fd.read(buf,0,Math.min(buf.length,ref.bytes-n),n);assert.ok(bytesRead>0);n+=bytesRead;h.update(buf.subarray(0,bytesRead));}
        assert.equal((await fd.read(buf,0,1,n)).bytesRead,0);same(await fd.stat({bigint:true}));same(await lstat(file,{bigint:true}));
        assert.equal(n,ref.bytes);assert.equal(h.digest('hex'),ref.sha256);
    }finally{await fd.close();}

}
export async function inspectStagedMacProductRuntimeProfile({releaseRoot,nativeEvidenceRoot,producerEvidenceRoot,producerReceipt:rawProducer,nativeReceipt:rawNative,expected:rawExpected}){
    const e=structuredClone(rawExpected),p=structuredClone(rawProducer),n=structuredClone(rawNative);
    assert.ok(requiresStagedMacRuntimeBinding(e));for(const k of ['sourceCommit','sourceTree'])assert.match(e[k],/^[a-f0-9]{40}$/);
    for(const k of ['runId','runAttempt'])assert.match(e[k],/^[1-9][0-9]{0,31}$/);
    // Independent caller must choose the source/run and roots; this function alone does not establish trust.
    assert.equal(p.schemaVersion,2);assert.equal(p.kind,'staged-artifact-producer');assert.equal(p.scope,'desktop-'+e.lane);
    context({...p,lane:p.scope.slice('desktop-'.length)},e);
    assert.equal(n.schemaVersion,1);assert.equal(n.kind,'staged-native-consumer');context(n,e);
    const arch=e.lane.slice('darwin-'.length);
    for(const r of [n.runtime,p.runtime]){assert.equal(r.platform,'darwin');assert.equal(r.arch,arch);assert.ok(typeof r.osRelease==='string'&&r.osRelease.length>0&&r.osRelease.length<256);assert.match(r.node,/^24\./);assert.match(r.executableSHA256,hash);assert.ok(path.posix.isAbsolute(r.executable));}
    assert.deepEqual(e.artifacts.map(x=>x.name).sort(),laneFiles(e.version,e.lane));
    assert.ok(['blocked','passed'].includes(n.status)&&['blocked','passed'].includes(p.status));
    validateArtifactRecords(p.artifacts,e.artifacts);validateArtifactRecords(n.artifacts,e.artifacts);
    const archive=uniqueRef(e.artifacts,'name',macAsset(arch)),buildInfo=uniqueRef(e.artifacts,'name',macManifest(arch),limit);
    const ids=['bundle-helper-installer','installed-runtime-identity'];
    const sub=n.cases.filter(row=>ids.includes(row.id));validateCases(sub,ids);
    const helper=ownRef(n.cases,ids[0],`${e.lane}/installed-environment.txt`,8192),identity=ownRef(n.cases,ids[1],`${e.lane}/installed-runtime-identity.json`,limit);
    const profileCase=p.cases.filter(row=>row.id==='desktop-production-runtime-profile');validateCases(profileCase,['desktop-production-runtime-profile']);
    const profileRef=ownRef(p.cases,'desktop-production-runtime-profile',`${e.lane}/product-runtime-profile.json`,limit);
    assert.equal(p.runtimeProfileSHA256,profileRef.sha256);
    assert.equal(new Set([archive.sha256,buildInfo.sha256,helper.sha256,identity.sha256,profileRef.sha256]).size,5,'Evidence roles must have distinct payloads.');
    const profile=await pinnedJSON(producerEvidenceRoot,profileRef,limit);
    strictKeys(profile,['schemaVersion','kind','scope',...contextFields,'archive','buildInfo','nativeHelper','nativeIdentity']);
    assert.equal(profile.schemaVersion,1);assert.equal(profile.kind,'mac-product-runtime-profile');assert.equal(profile.scope,p.scope);context(profile,e);
    assert.deepEqual(profile.archive,archive);assert.deepEqual(profile.buildInfo,buildInfo);assert.deepEqual(profile.nativeHelper,helper);assert.deepEqual(profile.nativeIdentity,identity);
    await verifyArchive(releaseRoot,archive);
    const actual=await pinnedJSON(nativeEvidenceRoot,identity,limit);
    assert.ok(Array.isArray(n.applications)&&n.applications.length===1);
    const binding=await readStagedMacRuntimeBinding(releaseRoot,nativeEvidenceRoot,n,e);
    validateRetainedRuntimeIdentity(actual,n,{...e,macRuntimeBinding:binding},'installed-runtime-identity');
    return Object.freeze({kind:'mac-product-runtime-profile-correlated-unqualified',lane:e.lane,sourceCommit:e.sourceCommit,sourceTree:e.sourceTree,runId:e.runId,runAttempt:e.runAttempt,profileSHA256:profileRef.sha256,issuerProvenance:'unverified',loaderProvenance:'unverified',releaseAcceptance:false});
}

// A hosted caller must use this projection rather than print internal assertions.
export async function inspectStagedMacProductRuntimeProfileRedacted(input){
    try{return await inspectStagedMacProductRuntimeProfile(input);}
    catch{return Object.freeze({kind:'mac-product-runtime-profile-correlation-refused',releaseAcceptance:false});}
}
