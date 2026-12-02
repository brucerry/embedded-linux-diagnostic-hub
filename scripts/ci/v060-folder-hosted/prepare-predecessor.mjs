import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

// Nonpublishing intake. The archive must already have an authorized custody route.
const [input, stage] = process.argv.slice(2);
const root = await fs.realpath(process.cwd());
const git = ref => execFileSync('/usr/bin/git', ['-C', root, 'rev-parse', ref], {encoding:'utf8'}).trim();
const product = '2192dccd5eb17772f632e64d27ead4a6698a51d1';
assert.equal(git('HEAD'), product);
assert.equal(git('HEAD^{tree}'), '239e2a4398fe884f7ea3417dbe376baebfdbef67');
assert.equal(await fs.realpath(stage),stage);
const st = await fs.lstat(stage);
assert(st.isDirectory() && st.uid === process.getuid() && (st.mode&0o777) === 0o700);
assert.deepEqual(await fs.readdir(stage),[]);
assert.equal(await fs.realpath(input),input);
const info = await fs.lstat(input);
assert(info.isFile() && !info.isSymbolicLink() && info.nlink === 1);

const load = name => import(path.join(root,'scripts/lib',name));
const {readLinuxTarPermanentMembers} = await load('linux-permanent-member-modes.mjs');
const {planLinuxPermanentEnvelope,prepareLinuxPermanentEnvelope} = await load('linux-setup-envelope.ts');
const {createLinuxEnvelopeDisk} = await load('linux-setup-envelope-disk.mjs');
const hash = data => createHash('sha256').update(data).digest('hex');
const archive = {
    asset:'Diagnostic-Hub-linux-x64.tar.gz',bytes:131885813,
    sha256:'f4436c5c0b22db37196a634b994712cfaa6994ffff081f22abcd29bb14674971',
};
assert.equal(path.basename(input),archive.asset);
assert.equal(info.size,archive.bytes);
let sourceRoot;
await readLinuxTarPermanentMembers(input,{expected:archive,consume(fd,name){
    assert.equal(name,'Diagnostic-Hub-linux-x64');
    sourceRoot = path.join(stage,name);
    execFileSync('/usr/bin/tar',['--no-same-owner','--same-permissions','-xzf','-','-C',stage],{stdio:[fd,'pipe','pipe']});
}});
assert(sourceRoot);
// Read the independent observation from the selected descriptor-backed archive.
const {observeLinuxGzipTar,linuxObservationWindow} = await load('linux-archive-members.mjs');
const {normalizeLinuxPackagerCensus} = await load('linux-release-observation.mts');
const {createReadStream} = await import('node:fs');
const {randomBytes} = await import('node:crypto');
const startedMs=performance.now();
const window=linuxObservationWindow({requestId:randomBytes(16).toString('hex'),startedMs,
    deadlineMs:startedMs+120000,now:()=>performance.now()});
const opened=await fs.open(input,'r');
let observed;
try {
    const check=await opened.stat();
    assert(check.dev===info.dev && check.ino===info.ino && check.isFile() && check.nlink===1);
    observed=await observeLinuxGzipTar(createReadStream(input,{fd:opened.fd,autoClose:false,highWaterMark:65536}),archive,window);
} finally { await opened.close(); }

const files=normalizeLinuxPackagerCensus(observed,archive.asset).payloadEntries.filter(x=>x.kind==='file')
    .map(({path,bytes,sha256,mode})=>({path,bytes,sha256,mode})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
assert.equal(files.length,80);
const sourceCommit='f30d8780919ea777fd72952b3e4442bb896e39d2';
const version='0.6.0-qualification.0';
const settings={platform:'linux',arch:'x64',uid:process.getuid(),euid:process.geteuid(),
    home:process.env.HOME,sourceRoot,outputRoot:path.join(stage,'envelope-a'),archivePath:input,archive,
    layout:'flat-linux-portable',version,sourceCommit,files,inventorySHA256:hash(JSON.stringify(files))};
const plan=planLinuxPermanentEnvelope(settings);
const pinned='a0642b7260972b2d769eb345b94503cbe16314513b6060e06332138c1f2cbc0d';
assert.equal(plan.descriptorSHA256,pinned);
const prepared=await prepareLinuxPermanentEnvelope(settings,createLinuxEnvelopeDisk());
assert.equal(prepared.status,'prepared-install-envelope',JSON.stringify(prepared));
assert.equal(prepared.descriptorSHA256,pinned);
assert.equal(hash(await fs.readFile(path.join(prepared.root,'diagnostic-hub-setup-payload.json'))),pinned);
const installSHA256=hash(await fs.readFile(path.join(prepared.root,'app/resources/linux-setup-install.cjs')));
assert.equal(installSHA256,'3240a0495b55313486c5f8e7078af35baa9b01d378ca976f371dcbf752a474a7');
console.log(JSON.stringify({kind:'private_predecessor_intake',sourceCommit,version,archive,
    descriptorSHA256:pinned,installSHA256,files:files.length,installed:false,releaseAcceptance:false}));
