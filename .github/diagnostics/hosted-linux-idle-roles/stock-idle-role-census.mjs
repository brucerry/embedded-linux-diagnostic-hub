import {sampleOwnedRoles} from './role-observer.mjs';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import {readdir,readFile,stat} from 'node:fs/promises';
import {createRequire} from 'node:module';
const [root, deps, executable, source, artifact]=process.argv.slice(2);
assert.match(source,/^[a-f0-9]{40}$/);
assert.match(artifact,/^[a-f0-9]{64}$/);
const digest=async()=>{const hash=createHash('sha256');for await(const chunk of createReadStream(executable))hash.update(chunk);return hash.digest('hex');};
assert.equal(await digest(),artifact);
const { _electron:electron }=createRequire(deps+'/package.json')('@playwright/test');
const report=(stage,detail={})=>console.log(JSON.stringify({stage,...detail}));
let app, primary, ownedMount;
let checkpoint='fuse-launch';
async function openStock() {
 const env={...process.env,FUSERMOUNT_PROG:'/usr/bin/fusermount3',TMPDIR:'/tmp'};
 delete env.APPIMAGE_EXTRACT_AND_RUN;
 delete env.ELECTRON_RUN_AS_NODE;
 app=await electron.launch({executablePath:executable,args:['--user-data-dir='+root+'/profile'],env,chromiumSandbox:true,timeout:35000});
 const page=await app.firstWindow({timeout:12000});
 assert.equal(await app.evaluate(()=>process.argv.includes('--no-sandbox')),false);
 const inner=await app.evaluate(()=>process.execPath);
 assert.ok(inner.startsWith('/tmp/.mount_'), 'Require a real FUSE launch');
 const mounts=(await readFile('/proc/self/mountinfo','utf8')).split('\n');
 const mounted=mounts.filter(line=>line.split(' ')[4]===path.dirname(inner) && line.includes(' - fuse.'));
 assert.equal(mounted.length,1);
 ownedMount=Object.freeze({id:mounted[0].split(' ')[0],path:path.dirname(inner)});
 const pid=app.process().pid;
 assert(Number.isSafeInteger(pid)&&pid>1);
 const identity=async()=>{
   const row=await readFile('/proc/'+pid+'/stat','utf8');
   const tail=row.slice(row.lastIndexOf(')')+2).split(' ');
   assert.match(tail[19],/^[1-9][0-9]*$/);
   assert.equal(await app.evaluate(()=>process.pid),pid);
   return pid+':'+tail[19];
 };
 return {page, generation:await identity(), identity};
}
async function closeStock() {
 const previous=app;
 const previousMount=ownedMount;
 assert.ok(previous&&previousMount);
 const proc=previous.process();
 await previous.close();
 assert.equal(proc.exitCode,0);
 const retired=async()=>!(await readFile('/proc/self/mountinfo','utf8')).split('\n').some(line=>{
   const f=line.split(' ');return f[0]===previousMount.id && f[4]===previousMount.path;
 });
 for(let i=0;i<40&&!(await retired());i++)await new Promise(r=>setTimeout(r,100));
 assert.equal(await retired(),true);
 app=undefined;ownedMount=undefined;
 report('stock-generation-retired');
}

let session;
const sampled=new Map();
try {
  const {page,identity}=await openStock();
  checkpoint='observer-session';
  await page.locator('#root').waitFor({state:'visible',timeout:10000});
  session=await app.context().newCDPSession(page);
  for(let i=1;i<=3;i++){
    checkpoint='owned-role-checkpoint-'+i;
    await new Promise(r=>setTimeout(r,600));
    const {privateIds,...result}=await sampleOwnedRoles({app,page,identity,session});
    for(const [pid,birth] of privateIds) sampled.set(pid,birth);
    report('idle-role-checkpoint',{ordinal:i,...result});
  }
  checkpoint='observer-detach';
  await session.detach();
  session=undefined;
  checkpoint='app-and-role-retirement';
  await closeStock();
  async function remaining(){
    for(const [pid,birth] of sampled) {
      let row;
      try{row=await readFile('/proc/'+pid+'/stat','utf8');}
      catch(e){if(e.code==='ENOENT')continue;throw e;}
      const current=Number(row.slice(row.lastIndexOf(')')+2).split(' ')[19]);
      if(current===birth)return true;
    }
    return false;
  }
  for(let i=0;i<40&&(await remaining());i++)await new Promise(r=>setTimeout(r,100));
  assert.equal(await remaining(),false);
  assert.equal(await digest(),artifact);
  report('stock-idle-observer-witness',{source,artifact,sampleCount:3,ownedProcesses:sampled.size,qualified:false});
} catch(error) {
  process.exitCode=1;
  report('checkpoint-failed',{checkpoint,reason:error?.name==='TimeoutError'?'timeout':error?.name==='AssertionError'?'assertion':'other'});
} finally {
  if(session)try{await session.detach();}catch{process.exitCode=1;report('observer-retirement-unconfirmed');}
  if(app)try{await closeStock();}catch{process.exitCode=1;report('app-retirement-unconfirmed');}
}
