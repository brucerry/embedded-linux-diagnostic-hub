import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {createReadStream} from 'node:fs';
const sha = b => createHash('sha256').update(b).digest('hex');
const root = await fs.realpath(process.cwd());
const outputRoot = process.argv[2];
assert.equal(await fs.realpath(outputRoot),outputRoot);
const sourceCommit = '2192dccd5eb17772f632e64d27ead4a6698a51d1';
const tree = '239e2a4398fe884f7ea3417dbe376baebfdbef67';
const git = (rev) => execFileSync('/usr/bin/git',['-C',root,'rev-parse', rev],{encoding:'utf8'}).trim();
assert.equal(git('HEAD'),sourceCommit);
assert.equal(git('HEAD^{tree}'),tree);
const load = file => import(path.join(root,'scripts/lib',file));
const {planLinuxPermanentEnvelope,prepareLinuxPermanentEnvelope} = await load('linux-setup-envelope.ts');
const {createLinuxEnvelopeDisk} = await load('linux-setup-envelope-disk.mjs');
const {readLinuxTarPermanentMembers} = await load('linux-permanent-member-modes.mjs');
const {observeLinuxGzipTar,linuxObservationWindow} = await load('linux-archive-members.mjs');
const {normalizeLinuxPackagerCensus} = await load('linux-release-observation.mts');
const asset='Diagnostic-Hub-linux-x64.tar.gz';
const archivePath=path.join(root,'release',asset);
const identity=JSON.parse(await fs.readFile(path.join(outputRoot,'archive.identity.json'),'utf8'));
assert.deepEqual(Object.keys(identity).sort(),['bytes','sha256']);
const {bytes,sha256}=identity;
assert(Number.isSafeInteger(bytes)&&bytes>0&&bytes<512*1024*1024);
assert(/^[a-f0-9]{64}$/.test(sha256));
const expected={bytes,sha256};
const extracted=await fs.mkdtemp(path.join(outputRoot,'verified-extract-'));
let sourceRoot;
await readLinuxTarPermanentMembers(archivePath,{expected,consume(fd,name){
    sourceRoot=path.join(extracted,name);
    execFileSync('/usr/bin/tar',['--no-same-owner','--same-permissions','-xzf','-','-C',extracted],{stdio:[fd,'pipe','pipe']});
}});
const requestId=randomBytes(16).toString('hex'), startedMs=performance.now();
const window=linuxObservationWindow({requestId,startedMs,deadlineMs:startedMs+120000,now:()=>performance.now()});
const archive=await fs.open(archivePath,'r');
let original;
try {
    original=await observeLinuxGzipTar(createReadStream(archivePath,{fd:archive.fd,autoClose:false,highWaterMark:65536}),expected,window);
} finally {await archive.close();}
const files=normalizeLinuxPackagerCensus(original,asset).payloadEntries.filter(r=>r.kind==='file')
  .map(({path,bytes,sha256,mode})=>({path,bytes,sha256,mode})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
const settings={platform:'linux',arch:'x64',uid:process.getuid(),euid:process.geteuid(),home:process.env.HOME,
  sourceRoot,outputRoot:path.join(outputRoot,'envelope'),archivePath,
  archive:{asset,bytes,sha256},layout:'flat-linux-portable',version:'0.6.0',
  sourceCommit,files,inventorySHA256:sha(JSON.stringify(files))};
const plan=planLinuxPermanentEnvelope(settings);
const result=await prepareLinuxPermanentEnvelope(settings,createLinuxEnvelopeDisk());
assert.equal(result.status,'prepared-install-envelope',JSON.stringify(result));
assert.equal(result.descriptorSHA256,plan.descriptorSHA256);
assert.equal(sha(await fs.readFile(path.join(result.root,'diagnostic-hub-setup-payload.json'))),result.descriptorSHA256);
console.log(JSON.stringify({sourceCommit,tree,archive:settings.archive,descriptorSHA256:result.descriptorSHA256,files:files.length,installSHA256:sha(await fs.readFile(path.join(result.root,'app','resources','linux-setup-install.cjs'))),
  exeSHA256:sha(await fs.readFile(path.join(result.root,'app','diagnostic-hub'))),releaseAcceptance:false,installed:false}));
