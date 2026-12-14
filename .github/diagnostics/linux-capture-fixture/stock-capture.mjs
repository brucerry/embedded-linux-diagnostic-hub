import assert from 'node:assert/strict';
import path from 'node:path';
import {readdir,readFile,stat} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {openFixture} from './ssh-fixture.mjs';
import {COMMAND,BYTES} from './payload.mjs';
import {verifyCapturePayload} from './payload-witness.mjs';
const [root, deps, executable]=process.argv.slice(2);
const { _electron:electron, expect }=createRequire(deps+'/package.json')('@playwright/test');
const fixture=await openFixture(deps);
const report=(stage,detail={})=>console.log(JSON.stringify({stage,...detail}));
let app, primary;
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
 assert.ok(mounts.some(line=>line.split(' ')[4]===path.dirname(inner) && line.includes(' - fuse.')));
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
 const constantCycle=async(ordinal,phase)=>{
   await step('Review');
   await expect(run).toBeEnabled({timeout:8000});
   const start=performance.now();
   await run.click();
   report('run-requested',{ordinal,phase});
   await expect.poll(()=>fixture.completed(),{timeout:65000}).toBe(ordinal);
   let hit;
   await expect.poll(async()=>{
     const rows=await catalog(); assert.ok(rows.length<=1);
     hit=rows[0]; return !!hit?.result;
   },{timeout:20000}).toBe(true);
   const capture=hit.meta.capture??hit.meta;
   assert.equal(capture.committedBytes,BYTES);
   assert.equal(capture.state,'complete');
   assert.equal(hit.result.completion,'exit');
   assert.equal(hit.result.exitCode,0);
   const file=path.join(captures,hit.id,'raw.jsonl');
   const raw=await verifyCapturePayload(file,capture.committedBytes,true);
   assert.ok((await stat(file)).size<=64*1024**2);
   await expect(flow.locator('.automation-state')).toContainText('Flow finished',{timeout:15000});
   const retained=flow.locator('.automation-results-heading').filter({hasText:'Stored SSH results'});
   await expect(retained).toHaveCount(1);
   await retained.getByRole('button',{name:'Clear retained results',exact:true}).click();
   await flow.getByRole('button',{name:'Delete all stored SSH captures',exact:true}).click();
   await expect.poll(async()=> (await catalog()).length,{timeout:15000}).toBe(0);
   const rawMissing=await stat(file).then(()=>false,e=>{if(e.code==='ENOENT')return true;throw e;});
   assert.equal(rawMissing,true);
   const durationMs=Math.round(performance.now()-start);
   report('capture-and-retire',{ordinal,phase,durationMs,bytes:capture.committedBytes,raw});
   return durationMs;
 };
 const warmStarted=performance.now();
 let warmCount=0, measuredCount=0;
 while(performance.now()-warmStarted<300000) await constantCycle(++warmCount,'warmup');
 const measuredStarted=performance.now();
 while(measuredCount<100 || performance.now()-measuredStarted<1800000) {
   assert.ok(performance.now()-measuredStarted<1980000,'Exceeded 33-minute measurement window');
   times.push(await constantCycle(warmCount+measuredCount+1,'measured'));
   measuredCount++;
 }
 const elapsed=performance.now()-measuredStarted;
 assert.ok(elapsed>=1800000 && elapsed<=1980000,'Measure for 30–33 minutes');
 assert.equal(fixture.completed(),warmCount+measuredCount);
 assert.equal((await catalog()).length,0);
 const sorted=[...times].sort((a,b)=>a-b);
 report('bounded-cycle-summary',{
   warmupMs:Math.round(measuredStarted-warmStarted),measuredMs:Math.round(elapsed),measuredCount,
   p50:sorted[Math.ceil(sorted.length*.5)-1],p95:sorted[Math.ceil(sorted.length*.95)-1],
   max:sorted.at(-1),initialProfileEntries:initial.length,catalogMode:'constant',gcMode:'normal',
   fullQualification:false,covered:'exact-fuse-ssh-capture-and-retire-only',
 });
} catch(error){primary=error;process.exitCode=1;throw error;}
finally {
 try{if(app){const proc=app.process();await app.close();assert.equal(proc.exitCode,0);report('app-exited',{code:proc.exitCode});}}
 catch(error){if(!primary) throw error;console.error('cleanup:',error.message);}
 finally{await fixture.close();assert.equal(fixture.remainingPeers(),0);report('fixture-closed');}
}
