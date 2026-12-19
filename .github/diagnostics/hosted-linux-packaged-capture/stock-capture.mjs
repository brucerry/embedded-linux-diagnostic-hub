import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {validate} from './repeat-witness.mjs';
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
const [root, deps, executable, source, artifact]=process.argv.slice(2);
assert.match(source,/^[a-f0-9]{40}$/);
assert.match(artifact,/^[a-f0-9]{64}$/);
const digest=async()=>{const hash=createHash('sha256');for await(const chunk of createReadStream(executable))hash.update(chunk);return hash.digest('hex');};
assert.equal(await digest(),artifact);
const { _electron:electron, expect }=createRequire(deps+'/package.json')('@playwright/test');
const fixture=await openFixture(deps);
const report=(stage,detail={})=>console.log(JSON.stringify({stage,...detail}));
let app, primary, ownedMount;
let checkpoint='fuse-launch';
try {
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
 const context={app:await identity(),source,artifact,byteCount:BYTES,cycles:2};
 const recordMemory=async(label,ordinal)=>{
   const [main,start]=(await identity()).split(':');
   assert.equal(main+':'+start,context.app);
   const {stdout,stderr}=await promisify(execFile)('/usr/bin/python3',[
     '-B',fileURLToPath(new URL('./proc_sample.py',import.meta.url)),main,start,
   ],{timeout:4000,maxBuffer:32768});
   assert.equal(stderr,'');
   const m=JSON.parse(stdout);
   assert.equal(m.scope,'app-descendants-only');
   assert(m.rows.length>=1 && m.rows.some(r=>r.pid===Number(main)&&r.startTicks===Number(start)));
   assert.equal(await identity(),context.app);
   report('memory-sample',{label,ordinal,pssKiB:m.pssKiB,rssKiB:m.rssKiB,processes:m.rows.length,scope:m.scope});
 };

 report('visible-fuse-window');
 checkpoint='open-connect-ui';
 await page.getByRole('button',{name:'Connect device',exact:true}).click({timeout:9000});
 const dialog=page.getByRole('dialog',{name:'Connect a Linux device',exact:true});
 checkpoint='fill-connect-ui';
 await dialog.getByLabel('Hostname or IP address').fill(fixture.host);
 await dialog.getByLabel('Port',{exact:true}).fill(String(fixture.port));
 await dialog.getByLabel('SSH username').fill(fixture.username);
 await dialog.getByLabel('Authentication',{exact:true}).selectOption('password');
 await dialog.getByLabel('Password',{exact:true}).fill(fixture.password);
 checkpoint='submit-connection';
 await dialog.getByRole('button',{name:'Connect via SSH',exact:true}).click();
 const verification=dialog.getByRole('alertdialog',{name:'Verify SSH device identity'});
 checkpoint='verify-ssh-fingerprint';
 await expect(verification.locator('.host-fingerprint').last().locator('code')).toHaveText(fixture.fingerprintDisplay,{timeout:12000});
 await expect(verification.locator('strong')).toHaveText(fixture.host+':'+fixture.port);
 checkpoint='trust-fixture';
 await verification.getByRole('button',{name:'Trust device',exact:true}).click();
 checkpoint='wait-connect-dismissal';
 await expect(dialog).not.toBeVisible({timeout:18000});
 checkpoint='read-live-updates';
 const live=page.getByRole('switch',{name:'Live updates',exact:true});
 if(await live.getAttribute('aria-checked')==='true') await live.click();
 report('trusted-connection');
 checkpoint='prepare-automation';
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
 const times=[], records=[], begun=performance.now();
 checkpoint='initial-memory-sample';
 await recordMemory('connected-empty',0);
 for (let ordinal=1;ordinal<=context.cycles;ordinal++) {
   assert.equal((await catalog()).length,0);
   assert.equal(fixture.completed(),ordinal-1);
   const witness=async(phase,captureId,data)=>records.push({
     phase,captureId,ordinal,app:await identity(),source,artifact,
     ms:Math.round(performance.now()-begun),...data,
   });
   await step('Review');
   await expect(run).toBeEnabled({timeout:8000});
   const start=performance.now();
   await run.click();
   const clicked=performance.now();
 checkpoint='run-capture';
   report('run-requested',{ordinal,at:Date.now()});
   await expect.poll(()=>fixture.completed(),{timeout:65000}).toBe(ordinal);
   const peerComplete=performance.now();
   report('fixture-finished-observed',{ordinal,at:Date.now(),sinceClickMs:Math.round(peerComplete-clicked)});
   let hit, observed=-Infinity;
   await expect.poll(async()=>{
     const rows=await catalog(); assert.ok(rows.length<=1);
     hit=rows[0];
     if(hit?.result || performance.now()-observed>=1900){
       observed=performance.now();
       report('capture-progress',{ordinal,at:Date.now(),sincePeerMs:Math.round(observed-peerComplete),committedBytes:hit ? (hit.meta.capture??hit.meta).committedBytes : null, resultPresent:Boolean(hit?.result)});
     }
     return !!hit?.result;
   },{timeout:20000}).toBe(true);
   const catalogReady=performance.now();
   const capture=hit.meta.capture??hit.meta;
   assert.equal(capture.committedBytes,BYTES);
   assert.equal(capture.state,'complete');
   assert.equal(hit.result.completion,'exit');
   assert.equal(hit.result.exitCode,0);
   await witness('capture-complete',hit.id,{completions:fixture.completed(),catalogCount:(await catalog()).length,exitCode:hit.result.exitCode});
   const file=path.join(captures,hit.id,'raw.jsonl');
   const raw=await verifyCapturePayload(file,capture.committedBytes,true);
   assert.ok((await stat(file)).size<=64*1024**2);
   await witness('payload-verified',hit.id,{bytes:raw.bytes,rawSHA256:raw.sha256});
   const payloadVerified=performance.now();
   await expect(flow.locator('.automation-state')).toContainText('Flow finished',{timeout:15000});
   const flowSettled=performance.now();
   const retained=flow.locator('.automation-results-heading').filter({hasText:'Stored SSH results'});
   await expect(retained).toHaveCount(1);
   const capturesView=flow.locator('[aria-label="Stored SSH captures"]').filter({has:page.getByRole('heading',{name:'Stored SSH results',exact:true})});
   await expect(capturesView).toHaveCount(1);
 checkpoint='export-cancel';
   const one=await exercisePackagedSaveCancel({app,view:capturesView,root,expect,captureEvidence:{id:hit.id,...raw}});
 checkpoint='export-recovery';
   const two=await exerciseRejectedNativeDestination({app,view:capturesView,root,expect,captureEvidence:{id:hit.id,...raw}});
   assert(!(await readdir(root)).some(n=>n.startsWith('cancel-out-')||n.startsWith('recovery-out-')));
   await witness('export-clean',hit.id,{destinationIds:[one.destinationId,two.destinationId],outsideControlPreserved:one.outsideControlPreserved&&two.outsideControlPreserved,partials:one.partials+two.partials});

   await retained.getByRole('button',{name:'Clear retained results',exact:true}).click();
   await flow.getByRole('button',{name:'Delete all stored SSH captures',exact:true}).click();
   await expect.poll(async()=> (await catalog()).length,{timeout:15000}).toBe(0);
   const rawMissing=await stat(file).then(()=>false,e=>{if(e.code==='ENOENT')return true;throw e;});
   assert.equal(rawMissing,true);
   await witness('capture-retired',hit.id,{catalogCount:(await catalog()).length,rawMissing});
 checkpoint='capture-memory-sample';
   await recordMemory('capture-cleared',ordinal);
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
   if(process.env.GITHUB_STEP_SUMMARY)
     await appendFile(process.env.GITHUB_STEP_SUMMARY,
       `Cycle ${ordinal}: ${JSON.stringify(phaseMs)} ms
`);
 }
 assert.equal(fixture.completed(),context.cycles);
 assert.equal(await digest(),artifact);
 report('two-cycle-witness',validate(records,context));
 report('bounded-cycle-summary',{cycleDurationsMs:times,initialProfileEntries:initial.length,fullQualification:false});
} catch(error){
 primary=error;process.exitCode=1;
 const name=error?.name, message=String(error?.message??'');
 const reason=name==='TimeoutError'?'timeout':name==='AssertionError'?'assertion':
   message.includes('strict mode violation')?'locator-ambiguity':
   message.includes('Target page, context or browser has been closed')?'page-closed':
   /^locator\./i.test(message)?'locator-error':'other';
 report('checkpoint-failed',{checkpoint,reason});
}
finally {
 try{if(app){const proc=app.process();await app.close();assert.equal(proc.exitCode,0);report('app-exited',{code:proc.exitCode});
 if(ownedMount){
   const retired=async()=>!(await readFile('/proc/self/mountinfo','utf8')).split('\n').some(line=>{const f=line.split(' ');return f[0]===ownedMount.id && f[4]===ownedMount.path;});
   for(let attempt=0;attempt<40&&!(await retired());attempt++)await new Promise(r=>setTimeout(r,100));
   assert.equal(await retired(),true);
   report('owned-fuse-retired');
 }}}
 catch(error){if(!primary) throw error;console.error('cleanup:',error.message);}
 finally{await fixture.close();assert.equal(fixture.remainingPeers(),0);report('fixture-closed');}
}
