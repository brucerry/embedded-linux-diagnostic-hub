import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, realpath, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { laneFiles, validateRetainedRuntimeIdentity } from './lib/staged-artifact-gate.mjs';
import { readBoundedReceiptBytes } from './lib/bounded-receipt-json.mjs';
import { recordStagedMacInstallMarker, readStagedMacRuntimeBinding } from './lib/staged-mac-runtime.mjs';
import { inspectStagedMacProductRuntimeProfileRedacted } from './lib/staged-mac-product-runtime-profile.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const git = (...args) => execFileSync('git', args, {encoding:'utf8',timeout:10000}).trim();
const fields = ['dev','ino','mode','nlink','size','mtimeNs','ctimeNs'];
const same = (a,b) => fields.forEach(k => assert.equal(a[k], b[k]));
async function pinFile(file,name,max) {
    assert.equal(await realpath(file), file);
    const a=await lstat(file,{bigint:true});
    assert.ok(a.isFile()&&!a.isSymbolicLink()&&a.nlink===1n&&a.size>0n&&a.size<=BigInt(max));
    const fd=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const hash=createHash('sha256');
    try {
        same(a,await fd.stat({bigint:true}));
        const bytes=Number(a.size),buf=Buffer.alloc(65536);
        let cursor=0;
        while(cursor<bytes) {
            const {bytesRead}=await fd.read(buf,0,Math.min(buf.length,bytes-cursor),cursor);
            assert.ok(bytesRead>0);cursor+=bytesRead;hash.update(buf.subarray(0,bytesRead));
        }
        assert.equal((await fd.read(buf,0,1,cursor)).bytesRead,0);
        same(a,await fd.stat({bigint:true}));same(a,await lstat(file,{bigint:true}));
        return {name,bytes,sha256:hash.digest('hex')};
    } finally {await fd.close();}
}
async function privateDir(dir) {
    assert.equal(await realpath(dir),dir);
    const s=await lstat(dir,{bigint:true});
    assert.ok(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===BigInt(process.getuid())&&(s.mode&0o077n)===0n);
    return s;
}
async function runCase(id,args,extra,cwd,env,timeout) {
    // No shell/log forwarding, no retry. A deadline or unconfirmed closure is nonpass.
    const cmd=[process.execPath,...args];
    const result=await new Promise((resolve,reject)=>{
        const child=spawn(cmd[0],cmd.slice(1),{cwd,env:{...env,...extra},stdio:'ignore',shell:false});
        const timer=setTimeout(()=>{reject(Error('deadline'));},timeout);
        child.once('error',e=>{clearTimeout(timer);reject(e);});
        child.once('close',(exitCode,signal)=>{clearTimeout(timer);resolve({exitCode,signal});});
    });
    assert.equal(result.exitCode,0);assert.equal(result.signal,null);
    return {id,status:'passed',command:cmd, ...result,evidence:[]};
}
if (process.argv.length === 4 && process.argv[2] === '--write-profile') {
    // Child writes one selected profile only, not a qualification receipt.
    const dir=process.argv[3];
    await privateDir(dir);
    const input=await readBoundedReceiptBytes(path.join(dir,'profile-input.json'),65536);
    const parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(input));
    assert.equal(parsed.kind,'mac-product-runtime-profile');
    assert.equal(parsed.schemaVersion,1);
    const output=path.join(dir,'product-runtime-profile.json');
    await writeFile(output,input,{flag:'wx',mode:0o600});
    assert.deepEqual(await readBoundedReceiptBytes(output,65536),input);
} else {
let phase='context';
try {
    assert.equal(process.platform,'darwin');assert.ok(['arm64','x64'].includes(process.arch));
    const lane='darwin-'+process.arch, env=process.env;
    const repo=await realpath(process.cwd());
    assert.equal(await realpath(env.GITHUB_WORKSPACE),repo);
    const sourceCommit=git('rev-parse','HEAD'),sourceTree=git('rev-parse','HEAD^{tree}');
    assert.equal(sourceCommit,env.GITHUB_SHA);assert.equal(sourceCommit,env.GITHUB_WORKFLOW_SHA);
    assert.equal(git('rev-parse','HEAD^'),'25940ec4a53b9fc16b681b75ffb31ee156298476');
    assert.equal(git('rev-parse','HEAD^^{tree}'),'4f59db3c83e58009c4d5c0c2b70ae149ddb7e5a9');
    assert.equal(git('status','--porcelain','--untracked-files=no'),'');
    assert.equal(env.GITHUB_REPOSITORY,'brucerry/embedded-linux-diagnostic-hub');
    assert.equal(env.GITHUB_EVENT_NAME,'push');assert.equal(env.GITHUB_RUN_ATTEMPT,'1');
    assert.match(env.GITHUB_RUN_ID,/^[1-9][0-9]{0,31}$/);
    assert.equal(env.GITHUB_JOB,'native');
    assert.equal(env.GITHUB_REF,'refs/heads/ci/v060-macos-runtime-replay-20261223');
    assert.equal(env.GITHUB_WORKFLOW_REF,'brucerry/embedded-linux-diagnostic-hub/.github/workflows/v060-macos-runtime-replay.yml@'+env.GITHUB_REF);
    assert.match(process.versions.node,/^24\./);
    const {version}=JSON.parse(await readBoundedReceiptBytes(path.join(repo,'package.json'),65536));
    assert.equal(version,'0.6.0');
    const context={version,sourceCommit,sourceTree,lane,runId:env.GITHUB_RUN_ID,runAttempt:env.GITHUB_RUN_ATTEMPT};
    // Only the real stock producer's expected names are considered.
    phase='archive-selection';
    const releaseRoot=path.join(repo,'release');assert.equal(await realpath(releaseRoot),releaseRoot);
    const archiveName='Diagnostic-Hub-macos-'+process.arch+'.zip';
    const records=async()=>Promise.all(laneFiles(version,lane).map(name=>pinFile(path.join(releaseRoot,name),name,name===archiveName?4*1024**3:1024*1024)));
    const artifacts=await records(),expected={...context,artifacts};
    const executable=await realpath(process.execPath);
    const nodePin=await pinFile(executable,'node',128*1024**2);
    const runtime={platform:process.platform,arch:process.arch,osRelease:os.release(),node:process.versions.node,executable,executableSHA256:nodePin.sha256};
    process.umask(0o077);
    const root=await realpath(await mkdtemp(path.join(await realpath(env.RUNNER_TEMP),'hub-mac-runtime-')));
    const nativeEvidenceRoot=path.join(root,'native'),producerEvidenceRoot=path.join(root,'producer');
    const dirs=[root,nativeEvidenceRoot,producerEvidenceRoot,path.join(nativeEvidenceRoot,lane),path.join(producerEvidenceRoot,lane)];
    for(const dir of dirs.slice(1)) await mkdir(dir,{mode:0o700});
    const snapshots=await Promise.all(dirs.map(privateDir));
    // Pass only necessary hosted environment; never focused test flags or injection hooks.
    const childEnv={};
    for(const key of ['HOME','PATH','TMPDIR','USER','LOGNAME','SHELL','LANG','LC_ALL','GITHUB_SHA','GITHUB_REF','GITHUB_RUN_ID','GITHUB_RUN_ATTEMPT','GITHUB_WORKSPACE','RUNNER_TEMP','CI','GITHUB_ACTIONS','PLAYWRIGHT_BROWSERS_PATH']) if(typeof env[key]==='string')childEnv[key]=env[key];
    const nativeReceipt={schemaVersion:1,kind:'staged-native-consumer',status:'blocked',...context,runtime,artifacts,applications:[],cases:[]};
    phase='installer';
    const marker=path.join(nativeEvidenceRoot,lane,'installed-environment.txt');
    const helper=await runCase('bundle-helper-installer',['tests/macos-installer-smoke.mjs'],{GITHUB_ENV:marker,HUB_MAC_RUNTIME_REPLAY:'1'},repo,childEnv,15*60*1000);
    const helperRef=await recordStagedMacInstallMarker(nativeEvidenceRoot,expected);
    helper.evidence.push(helperRef);nativeReceipt.cases.push(helper);
    const binding=await readStagedMacRuntimeBinding(releaseRoot,nativeEvidenceRoot,nativeReceipt,expected);
    for(const installed of [binding.executable,binding.asar])assert.equal(await realpath(installed),installed);
    phase='native-identity';
    const identityPath=path.join(nativeEvidenceRoot,lane,'installed-runtime-identity.json');
    const tsx=path.join(repo,'node_modules/tsx/dist/cli.mjs');
    const identityCase=await runCase('installed-runtime-identity',[tsx,'tests/staged-artifact-native.mts'],{HUB_TEST_EXECUTABLE:binding.executable,HUB_STAGED_ASSET:archiveName,HUB_STAGED_IDENTITY:identityPath},repo,childEnv,2*60*1000);
    const b=await readBoundedReceiptBytes(identityPath,65536);
    const actual=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b));
    const identityRef={path:lane+'/installed-runtime-identity.json',bytes:b.length,sha256:digest(b)};
    identityCase.evidence.push(identityRef);nativeReceipt.cases.push(identityCase);nativeReceipt.applications.push(actual);
    validateRetainedRuntimeIdentity(actual,nativeReceipt,{...expected,macRuntimeBinding:binding},'installed-runtime-identity');
    phase='profile';
    const scope='desktop-'+lane;
    const profile={schemaVersion:1,kind:'mac-product-runtime-profile',scope,...context,
        archive:artifacts.find(x=>x.name===archiveName),buildInfo:artifacts.find(x=>x.name==='macos-build-info-'+process.arch+'.json'),nativeHelper:helperRef,nativeIdentity:identityRef};
    const profilePath=lane+'/product-runtime-profile.json',profileBytes=Buffer.from(JSON.stringify(profile)+'\n');
    const fullProfile=path.join(producerEvidenceRoot,profilePath);
    const profileDir=path.join(producerEvidenceRoot,lane);
    await writeFile(path.join(profileDir,'profile-input.json'),profileBytes,{flag:'wx',mode:0o600});
    const producerCase=await runCase('desktop-production-runtime-profile',
        [path.resolve(process.argv[1]),'--write-profile',profileDir],{},repo,childEnv,30000);
    assert.deepEqual(await readBoundedReceiptBytes(fullProfile,65536),profileBytes);
    const profileRef={path:profilePath,bytes:profileBytes.length,sha256:digest(profileBytes)};
    producerCase.evidence.push(profileRef);
    const producerReceipt={schemaVersion:2,kind:'staged-artifact-producer',status:'blocked',...context,scope,runtime,artifacts,runtimeProfileSHA256:profileRef.sha256,cases:[producerCase]};
    phase='correlation';
    assert.deepEqual(await records(),artifacts);
    assert.deepEqual(await pinFile(executable,'node',128*1024**2),nodePin);
    const result=await inspectStagedMacProductRuntimeProfileRedacted({releaseRoot,nativeEvidenceRoot,producerEvidenceRoot,producerReceipt,nativeReceipt,expected});
    assert.equal(result.kind,'mac-product-runtime-profile-correlated-unqualified');
    assert.equal(result.releaseAcceptance,false);assert.equal(result.issuerProvenance,'unverified');assert.equal(result.loaderProvenance,'unverified');
    for(let i=0;i<dirs.length;i++){const s=await privateDir(dirs[i]);for(const k of ['dev','ino','uid','mode'])assert.equal(s[k],snapshots[i][k]);}
    console.log('HUB_MAC_RUNTIME_REPLAY_CORRELATED releaseAcceptance=false');
} catch {
    console.error('HUB_MAC_RUNTIME_REPLAY_REFUSED phase='+phase);
    process.exitCode=1;
}
}
