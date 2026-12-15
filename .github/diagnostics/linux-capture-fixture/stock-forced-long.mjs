import {createForcedSampler} from './forced-gc.mjs';
import {forcedWindow} from './forced-window.mjs';
import {newReceipt} from './receipt.mjs';
import {bindOwnedAppMain} from './lineage.mjs';
import { appendFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import {readdir,readFile,stat} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {openFixture} from './ssh-fixture.mjs';
import {COMMAND,BYTES} from './payload.mjs';
import {exerciseRejectedNativeDestination} from './packaged-save-recovery.mjs';
import {exercisePackagedSaveCancel} from './packaged-save-draft.mjs';
import {verifyCapturePayload} from './payload-witness.mjs';
import {admitStockAppImage} from './archive.mjs';
import {receipt as admissionCause} from './admission-cause.mjs';
import {privateProfileFrame} from './profile-binding.mjs';
import {readAdmittedMainMemory,readPairedRendererMemory} from './collect.mjs';
const phase=name=>process.stderr.write('HUB_APP_PHASE '+name+'\n');
phase('module-enter');
const [root, deps, executable, expectedAsarSHA256]=process.argv.slice(2);
assert.match(expectedAsarSHA256,/^[a-f0-9]{64}$/);
const { _electron:electron, expect }=createRequire(deps+'/package.json')('@playwright/test');
phase('dependencies-ready');
const fixture=await openFixture(deps);
phase('fixture-ready');
const report=(stage,detail={})=>console.log(JSON.stringify({stage,...detail}));
let app, primary, receipt;
let measured=false, appClosed=false;
try {
 const env={...process.env,FUSERMOUNT_PROG:'/usr/bin/fusermount3',TMPDIR:'/tmp'};
 delete env.APPIMAGE_EXTRACT_AND_RUN;
 delete env.ELECTRON_RUN_AS_NODE;
 const profile=root+'/profile';
 const privateDirectory=await privateProfileFrame(profile,process.getuid());
 phase('launch-enter');
 app=await electron.launch({executablePath:executable,args:['--user-data-dir='+profile,'--js-flags=--expose-gc'],env,chromiumSandbox:true,timeout:35000});
 phase('launched');
 const page=await app.firstWindow({timeout:12000});
 phase('window-ready');
 assert.equal(await app.evaluate(()=>process.argv.includes('--no-sandbox')),false);
 const inner=await app.evaluate(()=>process.execPath);
 assert.ok(inner.startsWith('/tmp/.mount_'), 'Require a real FUSE launch');
 const mounts=(await readFile('/proc/self/mountinfo','utf8')).split('\n');
 assert.ok(mounts.some(line=>line.split(' ')[4]===path.dirname(inner) && line.includes(' - fuse.')));
 phase('fuse-window-ready');
 const observedMainPid=await app.evaluate(()=>process.pid);
 phase('pid-ready');
 let admission;
 const readEffectiveProfile=()=>app.evaluate(({app})=>({pid:process.pid,profile:app.getPath('userData')}));
 try {admission=await admitStockAppImage({launcher:app.process(),observedMainPid,profile,expectedAsarSHA256,readEffectiveProfile,privateDirectory});}
 catch(error){
  process.stderr.write('HUB_APP_ADMISSION '+admissionCause(error)+'\n');
  let profileMatch='unavailable';
  try {
    const reported=await app.evaluate(({app},expected)=>app.getPath('userData')===expected,root+'/profile');
    profileMatch=reported===true?'matches':reported===false?'differs':'unavailable';
  } catch {}
  process.stderr.write('HUB_EFFECTIVE_PROFILE '+profileMatch+'\n');
  throw error;
 }
 phase('bundle-admitted');
 assert.equal(admission.qualified,false);
 const readVisibleRendererPid=()=>app.evaluate(({BrowserWindow})=>{
  const visible=BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed()&&w.isVisible());
  return visible.length===1?visible[0].webContents.getOSProcessId():null;
 });
 const readIdentity=async()=>{
   const launcher=app.process(), rendererPid=await readVisibleRendererPid();
   assert(Number.isSafeInteger(rendererPid)&&rendererPid>1&&rendererPid!==admission.pid);
   const [main,renderer]=await Promise.all([
     bindOwnedAppMain(launcher,admission.pid),
     bindOwnedAppMain(launcher,rendererPid),
   ]);
   assert.equal(main.mainStartTicks,admission.startTicks);
   return {mainPid:admission.pid,rendererPid,mainStart:main.mainStartTicks,rendererStart:renderer.mainStartTicks};
 };
 const sample=async()=>{
   const main=await readAdmittedMainMemory(app.process(),profile,admission);
   const renderer=await readPairedRendererMemory(app.process(),admission,readVisibleRendererPid);
   return {main:{Rss:main.Rss,Pss:main.Pss},renderer:{Rss:renderer.Rss,Pss:renderer.Pss}};
 };
 const take=createForcedSampler({app,page,identity:readIdentity,sample});
 const observations=[];
 const recordMemory=async label=>{
   phase('forced-gc-'+label+'-enter');
   const r=await take();
   for(const x of [r.usage.main,r.usage.renderer]) assert(Number.isFinite(x.Rss)&&x.Rss>0&&Number.isFinite(x.Pss)&&x.Pss>0);
   observations.push(r.ordinal);
   report('forced-gc-paired-sample',{ordinal:r.ordinal,mode:r.mode,label,mainGc:r.mainGc,rendererGc:r.rendererGc});
   phase('forced-gc-'+label+'-ok');
   return r;
 };
 await recordMemory('before');
 process.stderr.write('Matched owned Electron main and mounted ASAR to the independently pinned Linux tar.\n');
 report('visible-fuse-window');
 await page.getByRole('button',{name:'Connect device',exact:true}).click({timeout:9000});
 const dialog=page.getByRole('dialog',{name:'Connect a Linux device',exact:true});
 await dialog.getByLabel('Hostname or IP address').fill(fixture.host);
 await dialog.getByLabel('Port',{exact:true}).fill(String(fixture.port));
 await dialog.getByLabel('SSH username').fill(fixture.username);
 await dialog.getByLabel('Authentication',{exact:true}).selectOption('password');
 await dialog.getByLabel('Password',{exact:true}).fill(fixture.password);
 await dialog.getByRole('button',{name:'Connect via SSH',exact:true}).click();
 const verification=dialog.getByRole('alertdialog',{name:'Verify SSH device identity'});
 await expect(verification.locator('.host-fingerprint').last().locator('code')).toHaveText(fixture.fingerprintDisplay,{timeout:12000});
 await expect(verification.locator('strong')).toHaveText(fixture.host+':'+fixture.port);
 await verification.getByRole('button',{name:'Trust device',exact:true}).click();
 await expect(dialog).not.toBeVisible({timeout:18000});
 const live=page.getByRole('switch',{name:'Live updates',exact:true});
 if(await live.getAttribute('aria-checked')==='true') await live.click();
 report('trusted-connection');
 await page.getByRole('button',{name:'Automation',exact:true}).click();
 const flow=page.getByRole('region',{name:'Automation',exact:true});
 const step=async name=>{await flow.getByRole('navigation',{name:'Automation setup steps'}).getByRole('button',{name:new RegExp(name)}).click({timeout:7000});};
 await step('Connection');
 await flow.getByLabel('Automation transport',{exact:true}).selectOption('ssh');
 await flow.getByLabel('SSH execution mode',{exact:true}).selectOption('independent-script');
 await step('Commands');
 const removes=flow.getByRole('button',{name:'Remove',exact:true});
 while(await removes.count()>1) await removes.last().click();
 await flow.getByLabel('Enabled',{exact:true}).check();
 await flow.getByLabel('Command 1 script',{exact:true}).fill(COMMAND);
 await step('Timing');
 await flow.getByLabel('Command timeout',{exact:true}).fill('60');
 await flow.getByLabel('Command 1 delay',{exact:true}).fill('0');
 await flow.getByLabel('Run mode',{exact:true}).selectOption('immediate');
 await flow.getByLabel('Repeat completed flow',{exact:true}).uncheck();
 await flow.getByLabel('Capture device time',{exact:true}).uncheck();
 await step('Review');
 const run=flow.getByRole('button',{name:'Run once',exact:true});
 const captures=path.join(root,'profile','captures-v1');
 const catalog=async()=>{
   const ids=await readdir(captures).catch(error=>{if(error.code==='ENOENT') return [];throw error});
   const rows=[];
   for(const id of ids.filter(x=>/^[a-z0-9-]{16,60}$/i.test(x))){
     const base=path.join(captures,id);
     const pair=await Promise.all(['meta.json','result.json'].map(n=>readFile(path.join(base,n),'utf8').then(JSON.parse).catch(error=>{if(error.code==='ENOENT')return null;throw error})));
     if(pair[0]?.capture?.header?.command===COMMAND)rows.push({id,meta:pair[0],result:pair[1]});
   }
   return rows;
 };
 assert.equal(root,process.env.HOME);
 assert.notEqual(path.dirname(executable),root);
 assert.equal((await catalog()).length,0);
 const times=[];
 const diagnosticCycles=3;
 const nativeCycle=async ordinal=>{
   await step('Review');
   await expect(run).toBeEnabled({timeout:8000});
   const start=performance.now();
   await run.click();
   const clicked=performance.now();
   report('run-requested',{ordinal});
   await expect.poll(()=>fixture.completed(),{timeout:65000}).toBe(ordinal);
   const peerComplete=performance.now();
   let hit;
   await expect.poll(async()=>{
     const rows=await catalog(); assert.ok(rows.length<=1);
     hit=rows[0]; return !!hit?.result;
   },{timeout:20000}).toBe(true);
   const catalogReady=performance.now();
   const capture=hit.meta.capture??hit.meta;
   assert.equal(capture.committedBytes,BYTES);
   assert.equal(capture.state,'complete');
   assert.equal(hit.result.completion,'exit');
   assert.equal(hit.result.exitCode,0);
   const file=path.join(captures,hit.id,'raw.jsonl');
   const raw=await verifyCapturePayload(file,capture.committedBytes,true);
   assert.ok((await stat(file)).size<=64*1024**2);
   const payloadVerified=performance.now();
   await expect(flow.locator('.automation-state')).toContainText('Flow finished',{timeout:15000});
   const flowSettled=performance.now();
   const retained=flow.locator('.automation-results-heading').filter({hasText:'Stored SSH results'});
   await expect(retained).toHaveCount(1);
   const capturesView=flow.locator('[aria-label="Stored SSH captures"]').filter({has:page.getByRole('heading',{name:'Stored SSH results',exact:true})});
   await expect(capturesView).toHaveCount(1);
   report('packaged-save-cancel',await exercisePackagedSaveCancel({app,view:capturesView,root,expect,captureEvidence:{id:hit.id,...raw}}));
   report('packaged-save-recovery',await exerciseRejectedNativeDestination({app,view:capturesView,root,expect,captureEvidence:{id:hit.id,...raw}}));

   await retained.getByRole('button',{name:'Clear retained results',exact:true}).click();
   await flow.getByRole('button',{name:'Delete all stored SSH captures',exact:true}).click();
   await expect.poll(async()=> (await catalog()).length,{timeout:15000}).toBe(0);
   const rawMissing=await stat(file).then(()=>false,e=>{if(e.code==='ENOENT')return true;throw e;});
   assert.equal(rawMissing,true);
   const durationMs=Math.round(performance.now()-start);
   times.push(durationMs);
   const retired=performance.now();
   const delta=(a,b)=>Math.round(b-a);
   assert.ok(start<=clicked && clicked<=peerComplete && peerComplete<=catalogReady &&
     catalogReady<=payloadVerified && payloadVerified<=flowSettled && flowSettled<=retired);
   const phaseMs={click:delta(start,clicked),peer:delta(clicked,peerComplete),
     catalog:delta(peerComplete,catalogReady),verifyBytes:delta(catalogReady,payloadVerified),
     settle:delta(payloadVerified,flowSettled),retire:delta(flowSettled,retired)};
   report('capture-and-retire',{ordinal,durationMs,bytes:capture.committedBytes,raw,phaseMs});
   const forcedGc=await recordMemory('after');
   if(process.env.GITHUB_STEP_SUMMARY)
     await appendFile(process.env.GITHUB_STEP_SUMMARY,
       `Cycle ${ordinal}: ${JSON.stringify(phaseMs)} ms
`);
   return {payloadSHA256:raw.sha256,forcedGc};
 };

 receipt=newReceipt(path.join(root,'forced-soak-receipt.jsonl'));
 const outcome=await forcedWindow({now:()=>performance.now(),cycle:nativeCycle,emit:receipt.emit,packageSHA256:process.env.HUB_PINNED_APPIMAGE_SHA256});
 assert.equal(fixture.completed(),outcome.native);
 assert.equal(observations.length,outcome.native+1);
 measured=true;
 report('forced-GC-window-finished',{cycles:outcome.measured,fullQualification:false});
} catch(error){primary=error;process.exitCode=1;throw error;}
finally {
 try{if(app){const proc=app.process();await app.close();assert.equal(proc.exitCode,0);appClosed=true;report('app-exited',{code:proc.exitCode});}}
 catch(error){if(!primary) throw error;console.error('cleanup:',error.message);}
 finally{
  try{
   await fixture.close();assert.equal(fixture.remainingPeers(),0);report('fixture-closed');
   if(receipt&&measured&&appClosed&&!primary) receipt.emit({type:'exit',mode:'forced',result:'clean',fixtureClosed:true,ms:Math.floor(performance.now())});
  }finally{receipt?.close();}
 }
}
