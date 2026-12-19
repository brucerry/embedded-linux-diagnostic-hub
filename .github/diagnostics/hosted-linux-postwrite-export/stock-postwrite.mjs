import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import {readdir,readFile,stat} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {openFixture} from './ssh-fixture.mjs';
import {COMMAND,BYTES} from './payload.mjs';
import {verifyCapturePayload} from './payload-witness.mjs';
import {exercisePackagedPostwrite} from './packaged-postwrite.mjs';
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
 return {page, generation:await identity()};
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
try {
 const first=await openStock();
 const {page}=first;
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
 checkpoint='capture-in-first-generation';
 assert.equal((await catalog()).length,0);
 await expect(run).toBeEnabled({timeout:8000});
 await run.click();
 await expect.poll(()=>fixture.completed(),{timeout:65000}).toBe(1);
 await expect(flow.locator('.automation-state')).toContainText('Flow finished',{timeout:20000});
 let hit;
 await expect.poll(async()=>{const rows=await catalog();assert.ok(rows.length<=1);hit=rows[0];return !!hit?.result;},{timeout:15000}).toBe(true);
 assert.match(hit.id,/^[a-z0-9-]{16,60}$/i);
 assert.equal(hit.meta.capture.state,'complete');
 assert.equal(hit.meta.capture.committedBytes,BYTES);
 assert.equal(hit.result.exitCode,0);
 const rawFile=path.join(captures,hit.id,'raw.jsonl');
 const before=await verifyCapturePayload(rawFile,BYTES,true);
 checkpoint='postwrite-cancel-and-error';
 const view=flow.locator('[aria-label="Stored SSH captures"]').filter({has:page.getByRole('heading',{name:'Stored SSH results',exact:true})});
 await expect(view).toHaveCount(1);
 await exercisePackagedPostwrite({app,view,root,expect,captureEvidence:{id:hit.id,...before},report});
 checkpoint='capture-and-ownership-retirement';
 const row=view.locator('tr[data-capture-id="'+hit.id+'"]');
 await row.getByRole('checkbox').check();
 await view.getByRole('button',{name:'Delete selected captures',exact:true}).click();
 await expect(row).toHaveCount(0,{timeout:15000});
 assert.equal((await catalog()).length,0);
 assert.equal(await stat(rawFile).then(()=>false,e=>{if(e.code==='ENOENT')return true;throw e}),true);
 await closeStock();
 assert.equal(await digest(),artifact);
 await fixture.close();
 assert.equal(fixture.remainingPeers(),0);
 report('stock-native-postwrite-witness',{source,artifact,kind:'short-export-ownership-only',memoryQualified:false});
} catch(error) {
 primary=error;process.exitCode=1;
 const name=error?.name;
 report('checkpoint-failed',{checkpoint,reason:name==='TimeoutError'?'timeout':name==='AssertionError'?'assertion':'other'});
} finally {
 if (app) { try { await closeStock(); } catch(e) { process.exitCode=1;report('app-retirement-unconfirmed'); } }
 try { await fixture.close(); } catch(e) { process.exitCode=1;report('fixture-retirement-unconfirmed'); }
}
