import {once} from 'node:events';
import {packagedForceExit} from './execute.mjs';
import {bindForcedWitness} from './admission.mjs';
import {frameStartTicks} from './identity.mjs';
import {checkForcedRecovery} from './proof.mjs';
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
let app, primary, recoveryReceipt;
try {
 const env={...process.env,FUSERMOUNT_PROG:'/usr/bin/fusermount3',TMPDIR:'/tmp'};
 delete env.APPIMAGE_EXTRACT_AND_RUN;
 delete env.ELECTRON_RUN_AS_NODE;
 const profile=root+'/profile';
 const launch=async()=>{
 const privateDirectory=await privateProfileFrame(profile,process.getuid());
 phase('launch-enter');
 app=await electron.launch({executablePath:executable,args:['--user-data-dir='+profile],env,chromiumSandbox:true,timeout:35000});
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
 const recheck=()=>admitStockAppImage({launcher:app.process(),observedMainPid,profile,expectedAsarSHA256,readEffectiveProfile,privateDirectory});
 return {page,admission,recheck};
 };
 const {page,admission,recheck}=await launch();
 const readVisibleRendererPid=()=>app.evaluate(({BrowserWindow})=>{
  const visible=BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed()&&w.isVisible());
  return visible.length===1?visible[0].webContents.getOSProcessId():null;
 });
 const recordMemory=async(label)=>{
   try{
     const sample=await readAdmittedMainMemory(app.process(),profile,admission);
     phase('main-memory-'+label);
   const renderer=await readPairedRendererMemory(app.process(),admission,readVisibleRendererPid);
   phase('renderer-memory-'+label);
     if(process.env.GITHUB_STEP_SUMMARY)
       await appendFile(process.env.GITHUB_STEP_SUMMARY,`App main only, ${label}: RSS ${sample.Rss} KiB; PSS ${sample.Pss} KiB. Visible renderer only: RSS ${renderer.Rss} KiB; PSS ${renderer.Pss} KiB. Diagnostic, not a soak.\n`);
   }catch(error){
     process.stderr.write('HUB_MEMORY_SAMPLE '+label+' '+admissionCause(error)+'\n');throw error;
   }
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
 const initial = await readdir(path.join(root, 'profile'));
 assert.equal(root,process.env.HOME);
 assert.notEqual(path.dirname(executable),root);
 assert.equal((await catalog()).length,0);
 const times=[];
 const wantedForce=process.env.HUB_EXACT_FORCED_REOPEN==='1';
 const diagnosticCycles=wantedForce?1:3;
 for (let ordinal=1;ordinal<=diagnosticCycles;ordinal++) {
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

   if(wantedForce){
     const packageSHA=process.env.HUB_PINNED_APPIMAGE_SHA256;
     assert.match(packageSHA,/^[a-f0-9]{64}$/);
     const timestamp=()=>Math.floor(performance.now());
     const snapshot=async(launcher,subject,review)=>{
       const witness=await bindForcedWitness({launcher,subject,recheck:review,asarSHA256:expectedAsarSHA256});
       const launcherStartTicks=frameStartTicks(await readFile('/proc/'+launcher.pid+'/stat','utf8'),launcher.pid);
       return {...witness,launcherStartTicks,packageSHA,ms:timestamp()};
     };
     const first=app.process();
     const before=await snapshot(first,admission,recheck);
     const forced={...await packagedForceExit({root,launcher:first,subject:admission,asarSHA256:expectedAsarSHA256,recheck}),ms:timestamp()};
     if(first.exitCode===null&&first.signalCode===null)await once(first,'exit',{signal:AbortSignal.timeout(9000)});
     assert(first.exitCode!==null||first.signalCode!==null,'Prior launcher still alive');
     app=null;
     const reopened=await launch();
     const second=app.process();
     const reopen=await snapshot(second,reopened.admission,reopened.recheck);
     const rawReopened=await verifyCapturePayload(file,capture.committedBytes,true);
     assert.equal(rawReopened.sha256,raw.sha256);
     const rows=(await catalog()).filter(x=>x.id===hit.id);
     assert.equal(rows.length,1);
     assert.equal(rows[0].result.completion,'exit');
     const retainedWitness={...reopen,kind:'recovered-raw-capture',ok:true,sha256:rawReopened.sha256,ms:timestamp()};
     await app.close();
     assert.equal(second.exitCode,0);
     app=null;
     const clean={...reopen,kind:'clean-owned-exit',code:0,ms:timestamp()};
     recoveryReceipt=checkForcedRecovery({before,forced,reopen,retained:retainedWitness,clean},{packageSHA,asarSHA:expectedAsarSHA256,priorCaptureSHA:raw.sha256});
     break;
   }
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
   await recordMemory('after');
   if(process.env.GITHUB_STEP_SUMMARY)
     await appendFile(process.env.GITHUB_STEP_SUMMARY,
       `Cycle ${ordinal}: ${JSON.stringify(phaseMs)} ms
`);
 }
 assert.equal(fixture.completed(),diagnosticCycles);
 report('bounded-cycle-summary',{cycleDurationsMs:times,initialProfileEntries:initial.length,fullQualification:false});
} catch(error){primary=error;process.exitCode=1;throw error;}
finally {
 try{if(app){const proc=app.process();await app.close();assert.equal(proc.exitCode,0);report('app-exited',{code:proc.exitCode});}}
 catch(error){if(!primary) throw error;console.error('cleanup:',error.message);}
 finally{await fixture.close();assert.equal(fixture.remainingPeers(),0);report('fixture-closed');}
}
if(recoveryReceipt) report('forced-reopen-diagnostic',recoveryReceipt);
