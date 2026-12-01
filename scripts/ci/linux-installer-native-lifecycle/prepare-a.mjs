import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {createReadStream} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const [root, project]=process.argv.slice(2);
assert.equal(await fs.realpath(root),root);
assert(root.startsWith(process.env.HOME+'/.hub-rebuild.'));
const load=x=>import(pathToFileURL(project+'/scripts/lib/'+x));
const {planLinuxPermanentEnvelope,prepareLinuxPermanentEnvelope}=await load('linux-setup-envelope.ts');
const {createLinuxEnvelopeDisk}=await load('linux-setup-envelope-disk.mjs');
const {observeLinuxGzipTar,linuxObservationWindow}=await load('linux-archive-members.mjs');
const {normalizeLinuxPackagerCensus}=await load('linux-release-observation.mts');
const sha=b=>createHash('sha256').update(b).digest('hex');
const asset='Diagnostic-Hub-linux-x64.tar.gz';
const archivePath=root+'/'+asset, bytes=(await fs.stat(archivePath)).size;
assert.equal(bytes,131885813);
const sha256='f4436c5c0b22db37196a634b994712cfaa6994ffff081f22abcd29bb14674971';
const startedMs=performance.now(), requestId=randomBytes(16).toString('hex');
const window=linuxObservationWindow({requestId,startedMs,deadlineMs:startedMs+120000,now:()=>performance.now()});
const original=await observeLinuxGzipTar(createReadStream(archivePath,{highWaterMark:65536}),{bytes,sha256},window);
const files=normalizeLinuxPackagerCensus(original,asset).payloadEntries.filter(r=>r.kind==='file')
  .map(({path,bytes,sha256,mode})=>({path,bytes,sha256,mode})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
assert.equal(files.length,80);
const settings={platform:'linux',arch:'x64',uid:process.getuid(),euid:process.geteuid(),home:process.env.HOME,
  sourceRoot:root+'/Diagnostic-Hub-linux-x64',outputRoot:root+'/envelope',archivePath,
  archive:{asset,bytes,sha256},layout:'flat-linux-portable',version:'0.6.0-qualification.0',
  sourceCommit:'f30d8780919ea777fd72952b3e4442bb896e39d2',files,inventorySHA256:sha(JSON.stringify(files))};
const plan=planLinuxPermanentEnvelope(settings);
assert.equal(plan.descriptorSHA256,'a0642b7260972b2d769eb345b94503cbe16314513b6060e06332138c1f2cbc0d');
const out=await prepareLinuxPermanentEnvelope(settings,createLinuxEnvelopeDisk());
assert.equal(out.status,'prepared-install-envelope');
assert.equal(out.descriptorSHA256,plan.descriptorSHA256);
assert.equal(sha(await fs.readFile(out.root+'/diagnostic-hub-setup-payload.json')),plan.descriptorSHA256);
const seen=[];
async function verify(parent,prefix='') {
 for(const name of await fs.readdir(parent)){
  const full=path.join(parent,name),key=prefix+name,st=await fs.lstat(full);
  if(st.isDirectory()){await verify(full,key+'/');continue;}
  const ref=plan.files.find(x=>x.path===key);assert(ref&&st.isFile()&&st.nlink===1);
  assert.equal(st.size,ref.bytes);assert.equal(st.mode&0o777,ref.mode);assert.equal(sha(await fs.readFile(full)),ref.sha256);
  seen.push(key);
 }
}
await verify(out.root+'/app');
assert.equal(seen.length,80);
console.log(JSON.stringify({preparedDescriptorSHA256:plan.descriptorSHA256,verifiedFiles:seen.length,installed:false,releaseAcceptance:false}));
