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
assert.equal(bytes,131884259);
const sha256='44c4f9c454fd98c351ba7f087b8d17c367d3d683999a54b8ef3f8a1c96fab9ae';
const startedMs=performance.now(), requestId=randomBytes(16).toString('hex');
const window=linuxObservationWindow({requestId,startedMs,deadlineMs:startedMs+120000,now:()=>performance.now()});
const original=await observeLinuxGzipTar(createReadStream(archivePath,{highWaterMark:65536}),{bytes,sha256},window);
const files=normalizeLinuxPackagerCensus(original,asset).payloadEntries.filter(r=>r.kind==='file')
  .map(({path,bytes,sha256,mode})=>({path,bytes,sha256,mode})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
assert.equal(files.length,80);
const settings={platform:'linux',arch:'x64',uid:process.getuid(),euid:process.geteuid(),home:process.env.HOME,
  sourceRoot:root+'/Diagnostic-Hub-linux-x64',outputRoot:root+'/envelope',archivePath,
  archive:{asset,bytes,sha256},layout:'flat-linux-portable',version:'0.6.0',
  sourceCommit:'8078fb5f83b4d87c70e9806b1f90881a5c26da05',files,inventorySHA256:sha(JSON.stringify(files))};
const plan=planLinuxPermanentEnvelope(settings);
assert.equal(plan.descriptorSHA256,'80e23624ca75016e66681cd470fcd088dcadc2cde027122c5ef1470c7e1cbc8b');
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
