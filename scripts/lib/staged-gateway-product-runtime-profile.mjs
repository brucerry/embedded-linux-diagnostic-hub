import assert from 'node:assert/strict';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parseGatewayArchiveBuildRecord } from './gateway-build-record.mjs';
import { openGatewayArchiveBytes } from './inner-archive-inspection.mjs';
import { validatePreparedGatewayLock } from './gateway-lock-plan.mjs';
import {DEPENDENCY_BYTE_LIMITS,inspectLockedDependencyBytes} from './gateway-dependency-bytes.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const hash=/^[a-f0-9]{64}$/;
const exact=(o,k)=>assert.deepEqual(Object.keys(o).sort(),[...k].sort());
const count=(n,max)=>assert.ok(Number.isSafeInteger(n)&&n>=0&&n<=max);
function canonical(bytes,max){assert.ok(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=max);const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes),v=JSON.parse(raw);assert.equal(raw,JSON.stringify(v)+'\n');return v;}
function relative(p){assert.ok(typeof p==='string'&&p.length>0&&Buffer.byteLength(p)<=4096&&!path.posix.isAbsolute(p)&&!/[\\\x00-\x1f\x7f]/.test(p)&&p.split('/').every(x=>x&&x!=='.'&&x!=='..'));}
function absolute(p){assert.ok(typeof p==='string'&&p.startsWith('/')&&p!=='/'&&path.posix.normalize(p)===p&&Buffer.byteLength(p)<=4096&&!/[\\\x00-\x1f\x7f]/.test(p));}
function metadata(i,bytes,uid){exact(i,['dev','ino','uid','mode','nlink','size','mtimeMs','ctimeMs']);for(const k of ['dev','ino','uid','mode','nlink','size'])count(i[k],Number.MAX_SAFE_INTEGER);assert.equal(i.nlink,1);assert.equal(i.size,bytes);assert.ok((i.mode&0o170000)===0o100000&&(i.uid===uid||i.uid===0)&&!(i.mode&0o7022)&&Number.isFinite(i.mtimeMs)&&Number.isFinite(i.ctimeMs));}
function ref(bytes,record){exact(record,['name','bytes','sha256']);assert.ok(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length===record.bytes);assert.match(record.sha256,hash);assert.equal(sha(bytes),record.sha256);}
function parseLock(bytes){assert.ok(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=1024**2);return JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));}
function snapshot(x,max){assert.ok(Buffer.isBuffer(x)&&x.length>0&&x.length<=max);return Buffer.from(x);}
/** Diagnostic only: independently selected inputs must precede this computation. It cannot authenticate an observer or loaded bytes. */
export function inspectStagedGatewayProductRuntimeProfile(input,expected){
    exact(input,['buildBytes','archiveBytes','checksumBytes','sourceLockBytes','observationBytes','dependencyArchives']);exact(expected,['context','artifacts','buildRef','observationRef','selection']);
    const e=structuredClone(expected),b=snapshot(input.buildBytes,16*1024**2),a=snapshot(input.archiveBytes,128*1024**2),c=snapshot(input.checksumBytes,1024),o=snapshot(input.observationBytes,4*1024**2),s=snapshot(input.sourceLockBytes,1024**2);
    assert.equal(e.buildRef.name,'gateway-build.json');ref(b,e.buildRef);assert.equal(e.observationRef.name,'direct-child.json');ref(o,e.observationRef);
    const build=parseGatewayArchiveBuildRecord(b,e.context);assert.equal(sha(s),build.sourceLockSHA256);assert.ok(Array.isArray(e.artifacts)&&e.artifacts.length===2);for(const wanted of [build.archive,build.checksum]){const r=e.artifacts.filter(x=>x.name===wanted.name);assert.equal(r.length,1);assert.deepEqual(r[0],wanted);}ref(a,build.archive);ref(c,build.checksum);assert.ok(c.equals(Buffer.from(`${build.archive.sha256}  ${build.archive.name}\n`)));
    const contents=openGatewayArchiveBytes(a,build);let lock;try{const manifest=parseLock(contents.read('package.json'));const prepared=contents.read('package-lock.json');assert.equal(sha(prepared),build.preparedLockSHA256);lock=parseLock(prepared);validatePreparedGatewayLock(lock,manifest,parseLock(s));}finally{contents.releaseBytes();}
    const selection=e.selection;exact(selection,['node','root','uid']);exact(selection.node,['path','sha256']);absolute(selection.root);absolute(selection.node.path);assert.match(selection.node.sha256,hash);count(selection.uid,0xffffffff);
    const x=canonical(o,4*1024**2),unproved=['kernelExecutableMapping','loadedDependencyMapping','descendantRetirement','gatewayResourceOwnership','configurationIdentity','reviewedPolicy','normalGC','forcedGC'];
    exact(x,['schemaVersion','kind','scope','selectedSource','archive','buildRecordSHA256','dependencyOrigin','installation','parentReportedChild','directChildEvents',...unproved,'releaseAcceptance']);assert.equal(x.schemaVersion,1);assert.equal(x.kind,'final-gateway-runtime-observation');assert.equal(x.scope,'installed-bytes-and-direct-child');assert.equal(x.releaseAcceptance,false);for(const k of unproved)assert.equal(x[k],null);assert.deepEqual(x.selectedSource,e.context);assert.deepEqual(x.archive,build.archive);assert.equal(x.buildRecordSHA256,e.buildRef.sha256);
    const ins=x.installation;exact(ins,['root','files','treeSHA256','lockedPackageMetadataAgreement','selectedNode','dependencyArchiveIntegrity','loadedJavaScriptMapping']);assert.equal(ins.root,selection.root);assert.equal(ins.dependencyArchiveIntegrity,null);assert.equal(ins.loadedJavaScriptMapping,null);
    assert.ok(Array.isArray(ins.files)&&ins.files.length>0&&ins.files.length<=4096);const required=Object.keys(lock.packages).filter(p=>p&&!lock.packages[p].optional).sort();assert.deepEqual(ins.lockedPackageMetadataAgreement,required);const rows=new Map(),payload=new Map(build.payload.map(r=>[r.path,r]));let total=0,last;
    for(const row of ins.files){exact(row,['path','bytes','sha256','identity']);relative(row.path);assert.ok(last===undefined||last<row.path);last=row.path;assert.ok(!row.path.endsWith('.node'));count(row.bytes,64*1024**2);assert.match(row.sha256,hash);metadata(row.identity,row.bytes,selection.uid);total+=row.bytes;count(total,256*1024**2);rows.set(row.path,row);const p=payload.get(row.path);if(p)assert.deepEqual({path:row.path,bytes:row.bytes,sha256:row.sha256},p);else if(row.path!=='node_modules/.package-lock.json'){const parent=required.filter(p=>row.path.startsWith(p+'/')).sort((a,b)=>b.length-a.length)[0];assert.ok(parent&&!row.path.slice(parent.length+1).includes('node_modules/'));}}
    const parents=new Set(['']);for(const name of rows.keys()){let parent=path.posix.dirname(name);while(parent!=='.'){assert.ok(!rows.has(parent),'File is also a parent directory.');parents.add(parent);parent=path.posix.dirname(parent);}}count(rows.size+parents.size,4096);
    for(const p of payload.keys())assert.ok(rows.has(p));for(const p of required)assert.ok(rows.has(p+'/package.json'));assert.equal(ins.treeSHA256,sha(Buffer.from(JSON.stringify(ins.files)+'\n')));
    assert.equal(build.builder.runtime.executablePath,selection.node.path);assert.equal(build.builder.runtime.executableSHA256,selection.node.sha256);
    const node=ins.selectedNode;exact(node,['path','bytes','sha256','identity']);assert.equal(node.path,selection.node.path);assert.equal(node.sha256,selection.node.sha256);count(node.bytes,256*1024**2);assert.ok(node.bytes>0);metadata(node.identity,node.bytes,selection.uid);assert.ok(node.identity.mode&0o111);
    const child=x.parentReportedChild;exact(child,['pid','executable','arguments']);count(child.pid,Number.MAX_SAFE_INTEGER);assert.ok(child.pid>0);assert.equal(child.executable,selection.node.path);assert.deepEqual(child.arguments,[selection.node.path,path.posix.join(selection.root,'dist-gateway/main.cjs')]);
    const ev=x.directChildEvents;exact(ev,['sequence','spawn','exit','close','stdoutClosed','stderrClosed','stdoutBytes','stderrBytes']);assert.equal(ev.sequence,1);assert.equal(ev.spawn,true);assert.deepEqual(ev.exit,{code:0,signal:null});assert.deepEqual(ev.close,ev.exit);assert.equal(ev.stdoutClosed,true);assert.equal(ev.stderrClosed,true);for(const k of ['stdoutBytes','stderrBytes'])count(ev[k],Number.MAX_SAFE_INTEGER);
    // Reconstruct the observed origin from the exact five original locked
    // dependency archives, not from the producer's self-described origin.
    const originals=input.dependencyArchives,L=DEPENDENCY_BYTE_LIMITS;
    assert.ok(Array.isArray(originals)&&originals.length===5&&required.length===5);
    let compressed=0;
    for(const r of originals){exact(r,['path','bytes']);assert.ok(required.includes(r.path)&&Buffer.isBuffer(r.bytes)&&r.bytes.length>0&&r.bytes.length<=L.compressed);compressed+=r.bytes.length;count(compressed,L.compressedTotal);}
    const derived=inspectLockedDependencyBytes(lock,originals.map(({path,bytes})=>({path,bytes:snapshot(bytes,L.compressed)})));
    const installedDeps=ins.files.filter(r=>r.path.startsWith('node_modules/')&&r.path!=='node_modules/.package-lock.json').map(({path,bytes,sha256})=>({path,bytes,sha256}));
    assert.deepEqual(installedDeps,derived.files);
    const replayedOrigin={kind:'locked-archive-to-observed-file-comparison',selectedSource:e.context,gatewayArchiveSHA256:build.archive.sha256,buildRecordSHA256:e.buildRef.sha256,preparedLockSHA256:build.preparedLockSHA256,sourceLockSHA256:build.sourceLockSHA256,installationTreeSHA256:ins.treeSHA256,...derived,excludedInstallerMetadata:ins.files.filter(r=>r.path==='node_modules/.package-lock.json').map(r=>({...r})),loadedCodeObserved:false};
    assert.deepEqual(x.dependencyOrigin,replayedOrigin);
    return Object.freeze({kind:'gateway-product-runtime-profile-correlated-unqualified',sourceCommit:e.context.sourceCommit,sourceTree:e.context.sourceTree,runId:e.context.runId,runAttempt:e.context.runAttempt,observationSHA256:e.observationRef.sha256,issuerProvenance:'unverified',loaderProvenance:'unverified',releaseAcceptance:false});
}

export function inspectStagedGatewayProductRuntimeProfileRedacted(input,expected){try{return inspectStagedGatewayProductRuntimeProfile(input,expected);}catch{return Object.freeze({kind:'gateway-product-runtime-profile-correlation-refused',releaseAcceptance:false});}}
