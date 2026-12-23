import assert from 'node:assert/strict';
import path from 'node:path';
import * as fs from 'node:fs/promises';
import {constants} from 'node:fs';
import {createHash} from 'node:crypto';
import {createOwnedWebFiles} from '../lib/owned-web-files.mjs';
import {readStableArtifactFile} from '../lib/stable-artifact-file.mjs';
import {parseGatewayArchiveBuildRecord} from '../lib/gateway-build-record.mjs';
import {openGatewayArchiveBytes} from '../lib/inner-archive-inspection.mjs';
import {inspectStagedGatewayProductRuntimeProfileRedacted} from '../lib/staged-gateway-product-runtime-profile.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const digest=/^[a-f0-9]{64}$/;
const canonical=x=>Buffer.from(JSON.stringify(x)+'\n');
const artifactName='Diagnostic-Hub-Gateway-0.6.0.tar.gz',recordName='gateway-build.json',sidecar=artifactName+'.sha256';
const caps={[recordName]:16*1024**2,[artifactName]:128*1024**2,[sidecar]:1024,'source-package-lock.json':1024**2,'selected-node.bin':128*1024**2};
function json(b){const x=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b));assert.ok(canonical(x).equals(b));return x;}
function ref(name,b){return {name,bytes:b.length,sha256:hash(b)};}
function sameRef(name,b,r){assert.deepEqual(ref(name,b),r);}
const env=process.env,uid=process.getuid();
let phase='context';
try{
 const [mode,sourceCommit,sourceTree]=process.argv.slice(2);
 assert.equal(process.argv.length,5);assert.ok(['--select','--replay'].includes(mode));
 assert.ok(uid>0);assert.equal(process.platform,'linux');assert.equal(process.arch,'x64');assert.equal(process.version,'v24.22.0');
 assert.equal(env.GITHUB_REPOSITORY,'brucerry/embedded-linux-diagnostic-hub');
 assert.equal(env.GITHUB_REF,'refs/heads/ci/v060-gateway-runtime-replay-20261223');
 assert.equal(env.GITHUB_WORKFLOW_REF,env.GITHUB_REPOSITORY+'/.github/workflows/v060-gateway-runtime-profile.yml@'+env.GITHUB_REF);
 assert.equal(env.GITHUB_EVENT_NAME,'push');assert.equal(env.GITHUB_RUN_ATTEMPT,'1');assert.equal(env.GITHUB_JOB,'gateway_build');assert.equal(env.RUNNER_ENVIRONMENT,'github-hosted');
 assert.match(env.GITHUB_RUN_ID,/^[1-9][0-9]{0,31}$/);assert.match(sourceCommit,/^[a-f0-9]{40}$/);assert.match(sourceTree,/^[a-f0-9]{40}$/);
 assert.equal(sourceCommit,env.GITHUB_SHA);assert.equal(sourceCommit,env.GITHUB_WORKFLOW_SHA);
 const context={scope:'gateway',version:'0.6.0',sourceCommit,sourceTree,runId:env.GITHUB_RUN_ID,runAttempt:'1',jobKey:'gateway_build'};
 const root=await fs.realpath(process.cwd());assert.equal(root,process.cwd());assert.equal(root,env.GITHUB_WORKSPACE);
 const nodePath=await fs.realpath(process.execPath);assert.equal(nodePath,process.execPath);
 const validation=path.join(root,'validation'),artifacts=path.join(validation,'gateway-current-build','artifacts'),selectionName='gateway-runtime-replay-selection.json';
 const dirs=new Map();
 async function dirCheck(dir){
   const stat=await fs.lstat(dir);assert.ok(stat.isDirectory()&&!stat.isSymbolicLink()&&stat.uid===uid&&(stat.mode&0o077)===0);
   assert.equal(await fs.realpath(dir),dir);return stat;
 }
 async function remember(dir){dirs.set(dir,await dirCheck(dir));}
 async function checkDirs(){for(const [dir,prior] of dirs){const now=await dirCheck(dir);for(const k of ['dev','ino','uid','mode','nlink','size','mtimeMs','ctimeMs'])assert.equal(now[k],prior[k]);}}
 function privateFile(s){assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.uid===uid&&(s.mode&0o077)===0);return s;}
 async function read(base,name,max,priv=true){
   const owned=createOwnedWebFiles(fs);let port=owned.filesystem;
   if(priv){const orig=port;port={...orig,lstat:async p=>privateFile(await orig.lstat(p)),open:async(...a)=>{const h=await orig.open(...a);return {...h,stat:async()=>privateFile(await h.stat())};}};}
   try{return (await readStableArtifactFile(base,name,max,port)).bytes;}
   finally{owned.owner.assertSettled();}
 }
 async function outputSelection(value){
   const output=env.GITHUB_OUTPUT;
   assert.ok(typeof output==='string'&&path.isAbsolute(output));assert.equal(path.dirname(output),path.join(env.RUNNER_TEMP,'_runner_file_commands'));
   assert.equal(await fs.realpath(output),output);
   const before=await fs.lstat(output);assert.ok(before.isFile()&&!before.isSymbolicLink()&&before.nlink===1&&before.uid===uid);
   const same=s=>{assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1);for(const k of ['dev','ino','uid','mode'])assert.equal(s[k],before[k]);};
   const b=Buffer.from('selection_sha256='+value+'\n'),h=await fs.open(output,constants.O_WRONLY|constants.O_APPEND|constants.O_NOFOLLOW|constants.O_NONBLOCK);
   try{same(await h.stat());assert.equal((await h.write(b,0,b.length,null)).bytesWritten,b.length);const end=await h.stat();same(end);assert.equal(end.size,before.size+b.length);const named=await fs.lstat(output);same(named);assert.equal(named.size,end.size);assert.equal(await fs.realpath(output),output);}finally{await h.close();}
 }
 phase='select-build';
 await remember(artifacts);
 const recordBytes=await read(artifacts,recordName,caps[recordName]),archiveBytes=await read(artifacts,artifactName,caps[artifactName]),checksumBytes=await read(artifacts,sidecar,caps[sidecar]);
 const sourceLockBytes=await read(root,'package-lock.json',caps['source-package-lock.json'],false);
 const nodeBytes=await read(path.dirname(nodePath),path.basename(nodePath),caps['selected-node.bin'],false);
 const build=parseGatewayArchiveBuildRecord(recordBytes,context);
 assert.deepEqual(build.archive,ref(artifactName,archiveBytes));assert.deepEqual(build.checksum,ref(sidecar,checksumBytes));assert.equal(build.sourceLockSHA256,hash(sourceLockBytes));
 assert.equal(build.builder.runtime.executablePath,nodePath);assert.equal(build.builder.runtime.executableSHA256,hash(nodeBytes));
 const selected={context,buildRef:ref(recordName,recordBytes),artifacts:[ref(artifactName,archiveBytes),ref(sidecar,checksumBytes)],sourceLock:ref('source-package-lock.json',sourceLockBytes),node:{path:nodePath,...ref('selected-node.bin',nodeBytes)},uid};
 if(mode==='--select'){
   await checkDirs();await dirCheck(validation);
   const bytes=canonical(selected),owned=createOwnedWebFiles(fs);
   await owned.filesystem.writeFile(path.join(validation,selectionName),bytes,{flag:'wx'});owned.owner.assertSettled();
   assert.deepEqual(await read(validation,selectionName,16*1024),bytes);
   await outputSelection(hash(bytes));console.log('HUB_GATEWAY_PREOBSERVER_SELECTION_BOUND_UNQUALIFIED');
 }else{
   phase='selection-readback';
   await remember(validation);
   assert.match(env.EXPECTED_SELECTION_SHA256,digest);
   const sel=await read(validation,selectionName,16*1024);assert.equal(hash(sel),env.EXPECTED_SELECTION_SHA256);assert.deepEqual(json(sel),selected);
   const temporary=await fs.realpath(env.RUNNER_TEMP);assert.equal(temporary,env.RUNNER_TEMP);
   assert.ok(temporary!==root&&!temporary.startsWith(root+'/'));
   const namespace=path.join(temporary,'diagnostic-hub-gateway-'+context.runId+'-attempt-1'),privateValidation=path.join(namespace,'validation'),runtime=path.join(privateValidation,'gateway-runtime'),inputs=path.join(runtime,'inputs'),observations=path.join(runtime,'observations'),install=path.join(runtime,'install');
   for(const d of [namespace,privateValidation,runtime,inputs,observations,install])await remember(d);
   phase='private-input-readback';
   const copiedRecord=await read(inputs,recordName,caps[recordName]),copiedArchive=await read(inputs,artifactName,caps[artifactName]),copiedChecksum=await read(inputs,sidecar,caps[sidecar]),copiedSource=await read(inputs,'source-package-lock.json',caps['source-package-lock.json']),copiedNode=await read(inputs,'selected-node.bin',caps['selected-node.bin']);
   sameRef(recordName,copiedRecord,selected.buildRef);sameRef(artifactName,copiedArchive,selected.artifacts[0]);sameRef(sidecar,copiedChecksum,selected.artifacts[1]);sameRef('source-package-lock.json',copiedSource,selected.sourceLock);sameRef('selected-node.bin',copiedNode,ref('selected-node.bin',nodeBytes));
   const contents=openGatewayArchiveBytes(copiedArchive,build);let lock;try{lock=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(contents.read('package-lock.json')));}finally{contents.releaseBytes();}
   const required=Object.keys(lock.packages).filter(p=>p&&!lock.packages[p].optional).sort();assert.equal(required.length,5);
   const dependencyArchives=[];let total=0;
   for(const [i,p] of required.entries()){const n='dependency-'+String(i+1).padStart(2,'0')+'.tgz',bytes=await read(inputs,n,16*1024**2);total+=bytes.length;assert.ok(total<=128*1024**2);dependencyArchives.push({path:p,bytes});}
   phase='direct-child-replay';
   const observationBytes=await read(observations,'direct-child.json',4*1024**2),o=json(observationBytes);
   assert.deepEqual(json(await read(observations,'installation.json',4*1024**2)),o.installation);
   assert.deepEqual(json(await read(observations,'dependency-origin.json',4*1024**2)),o.dependencyOrigin);
   const result=inspectStagedGatewayProductRuntimeProfileRedacted({buildBytes:copiedRecord,archiveBytes:copiedArchive,checksumBytes:copiedChecksum,sourceLockBytes:copiedSource,observationBytes,dependencyArchives},{context,artifacts:selected.artifacts,buildRef:selected.buildRef,observationRef:ref('direct-child.json',observationBytes),selection:{root:install,node:{path:nodePath,sha256:hash(nodeBytes)},uid}});
   assert.equal(result.kind,'gateway-product-runtime-profile-correlated-unqualified');assert.equal(result.releaseAcceptance,false);assert.equal(result.issuerProvenance,'unverified');assert.equal(result.loaderProvenance,'unverified');
   await checkDirs();assert.equal(hash(await read(validation,selectionName,16*1024)),env.EXPECTED_SELECTION_SHA256);
   console.log('HUB_GATEWAY_DIRECT_RUNTIME_REPLAYED_UNQUALIFIED');
 }
}catch{console.error('HUB_GATEWAY_RUNTIME_REPLAY_REFUSED phase='+phase);process.exitCode=1;}
