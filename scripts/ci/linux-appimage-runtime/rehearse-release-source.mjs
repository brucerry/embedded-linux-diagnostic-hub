/** Test-only source and checksum exercise. Cannot grant publication permission. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import {inspectLinuxReleaseSource} from './release-source-fence.mjs';

import {recordTaggedSource} from './record-tagged-source.mjs';

const [stagingArg,outArg]=process.argv.slice(2);
assert.equal(process.argv.length,4);
const root=process.cwd(), staging=await fs.realpath(stagingArg), out=await fs.realpath(outArg);
assert.deepEqual(await fs.readdir(out),[]);
const original=path.join(staging,'release'), context={};
await assert.rejects(()=>inspectLinuxReleaseSource({root,releaseDir:original,planFile:path.join(out,'not-created'),env:context}),
    /LINUX_PRIVATE_METADATA_NOT_RELEASE/);

const meta=JSON.parse(await fs.readFile(path.join(original,'linux-build-info.json'),'utf8'));
assert.equal(meta.kind,'private-linux-build');
assert.equal(meta.version,'0.6.0');
assert.equal(meta.commit,'c7ce943cb42c423f360bcb1fb71e9d5ba259b5c8');
assert.equal(meta.sourceTree,'0ee64765dbc3a1c83816e701a4912587992075ed');
const git=(...args)=>execFileSync('/usr/bin/git',args,{timeout:30000,maxBuffer:65536,encoding:'utf8'}).trim();
const repo=path.join(out,'test-only-checkout');
git('-c','protocol.file.allow=always','clone','--shared','--no-checkout',root,repo);
git('-C',repo,'checkout','--detach',meta.commit);
git('-C',repo,'tag','v'+meta.version);
const admission='scripts/ci/linux-appimage-runtime-admission.py';
await fs.copyFile(path.join(root,admission),path.join(repo,admission),1);
const releaseDir=path.join(out,'synthetic-release-shape');
await fs.cp(original,releaseDir,{recursive:true,errorOnExist:true,force:false});
const planFile=path.join(out,'test-only-plan.json');
const plan={schema:1,kind:'linux-release-producer-plan',version:meta.version,commit:meta.commit,tree:meta.sourceTree,
    runtimeSHA256:'a2ec544005ca424d2262b1379e39abef4c21d310b8190aadbbcae8ea9c28f57e',assets:meta.assets};
const raw=Buffer.from(JSON.stringify(plan));
const planSHA256=createHash('sha256').update(raw).digest('hex');
await fs.writeFile(planFile,raw,{flag:'wx'});
// Provide a positive data shape without modifying/relabelling the real staging output.
await fs.writeFile(path.join(releaseDir,'linux-build-info.json'),JSON.stringify({
    version:meta.version,commit:meta.commit,platform:'linux',arch:'x64',assets:meta.assets,
    validation:'Synthetic contract test only. Not release evidence.',
}));
const env={GITHUB_REF_TYPE:'tag',GITHUB_REF_NAME:'v'+meta.version,GITHUB_SHA:meta.commit};
const args={root:repo,releaseDir,planFile,planSHA256,env};
const approved=await inspectLinuxReleaseSource(args);
assert.equal(approved.readinessOnly,true);
assert.equal(approved.publicationAllowed,false);
await assert.rejects(()=>inspectLinuxReleaseSource({...args,env:{...env,GITHUB_REF_TYPE:'branch'}}),/LINUX_RELEASE_PLAN_SOURCE/);
await assert.rejects(()=>inspectLinuxReleaseSource({...args,env:{...env,GITHUB_SHA:'1'.repeat(40)}}),/LINUX_RELEASE_PLAN_SOURCE/);
// This receipt exists only to test the handoff; it never travels to release jobs.
const runEnv={...env,GITHUB_RUN_ID:'1',GITHUB_RUN_ATTEMPT:'1'};
const receipt={schema:1,kind:'linux-tagged-producer-receipt',version:meta.version,commit:meta.commit,
    tree:meta.sourceTree,runId:runEnv.GITHUB_RUN_ID,runAttempt:runEnv.GITHUB_RUN_ATTEMPT,planSHA256,assets:plan.assets};
const receiptFile=path.join(out,'test-only-receipt.json'), receiptBytes=Buffer.from(JSON.stringify(receipt));
const receiptSHA256=createHash('sha256').update(receiptBytes).digest('hex');
await fs.writeFile(receiptFile,receiptBytes,{flag:'wx'});
const handoffFile=path.join(out,'test-only-handoff.json');
const handoffArgs={...args,receiptFile,receiptSHA256,out:handoffFile,env:runEnv};
await assert.rejects(()=>recordTaggedSource({...handoffArgs,env:{...runEnv,GITHUB_RUN_ATTEMPT:'2'}}),/LINUX_PRODUCER_RECEIPT_SOURCE/);
await assert.rejects(()=>fs.stat(handoffFile),{code:'ENOENT'});
const handoff=await recordTaggedSource(handoffArgs);
assert.equal(handoff.publicationAllowed,false);
assert.equal(handoff.producerReceiptSHA256,receiptSHA256);
assert.equal(JSON.parse(await fs.readFile(handoffFile,'utf8')).commit,meta.commit);
await assert.rejects(()=>recordTaggedSource(handoffArgs),{code:'EEXIST'});
await fs.appendFile(path.join(releaseDir,'Diagnostic-Hub-linux-x64.AppImage.sha256'),'invalid\n');
await assert.rejects(()=>inspectLinuxReleaseSource(args),/LINUX_RELEASE_SIDECAR/);
assert.equal(JSON.parse(await fs.readFile(path.join(original,'linux-build-info.json'),'utf8')).kind,'private-linux-build');
console.log('Read-only source rehearsal passed: exact package shape accepted; private records, untagged source, incorrect source, wrong attempt and changed sidecar refused; source handoff remained non-publishing.');
