'use strict';
const a = require('node:assert/strict');
const fs = require('node:fs');
const {performance} = require('node:perf_hooks');

function statIdentity(text,pid) {
    const end=text.lastIndexOf(') ');
    a.ok(end>0 && text.startsWith(`${pid} (`), 'Process stat PID mismatch');
    const f=text.slice(end+2).trim().split(/\s+/);
    a.ok(!['Z','X','x'].includes(f[0]) && /^[1-9][0-9]*$/.test(f[19]??''), 'Process not active or start tick missing');
    return f[19];
}

function procSample(pid, expected, read=(file)=>fs.readFileSync(file,'utf8')) {
    a.ok(Number.isSafeInteger(pid) && pid>1);
    const dir=`/proc/${pid}`;
    const before=statIdentity(read(`${dir}/stat`),pid);
    const status=read(`${dir}/status`);
    const after=statIdentity(read(`${dir}/stat`),pid);
    a.equal(before,after,'Process identity changed during RSS read');
    if(expected!==undefined) a.equal(before,expected,'Process identity changed since admission');
    const m=/^VmRSS:[ \t]+([0-9]+) kB[ \t]*$/m.exec(status);
    const rss=m ? Number(m[1])*1024 : null;
    a.ok(Number.isSafeInteger(rss) && rss>0,'Positive RSS not observed');
    return {start:before,rssBytes:rss};
}

async function runMemoryPilot(app,page,expect,identity) {
    a.equal(await page.evaluate(()=>typeof globalThis.gc),'undefined','Unexpected forced GC in normal-mode pilot');
    const active=page.getByRole('region',{name:'Automation',exact:true});
    const overview=page.getByRole('heading',{name:'Device overview'});
    const samples=[], starts={};
    const begin=performance.now();
    const sample=async (phase,ordinal) => {
        const pids=await app.evaluate(({BrowserWindow})=>({
            main:process.pid, renderer:BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId()}));
        a.deepEqual(pids,{main:identity.mainPid,renderer:identity.rendererPid});
        const fields={};
        for (const name of ['main','renderer']) {
            const item=procSample(pids[name],starts[name]);
            starts[name] ??= item.start;
            fields[name]=item.rssBytes;
        }
        const elapsedMs=Math.round(performance.now()-begin);
        a.ok(elapsedMs>=0 && elapsedMs<=60000 && (!samples.length || elapsedMs>=samples.at(-1).elapsedMs));
        samples.push({phase,ordinal,elapsedMs,mainRSSBytes:fields.main,rendererRSSBytes:fields.renderer});
    };
    const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await expect(overview).toBeVisible({timeout:4000});
    await settle();
    await sample('overview-baseline',0);
    for(let i=1;i<=3;i++){
        await page.getByRole('button',{name:'Automation',exact:true}).click({timeout:4000});
        await expect(active).toBeVisible({timeout:4000});
        await sample('automation-visible',i);
        await page.getByRole('button',{name:'Overview',exact:true}).click({timeout:4000});
        await expect(overview).toBeVisible({timeout:4000});
        await settle();
        await sample('overview-settled',i);
    }
    a.equal(samples.length,7);
    return {kind:'normal-mode-memory-pilot',scope:'main-and-primary-renderer-only',cycles:3,
        settle:'visible-overview-and-two-animation-frames',identityStable:true,samples,
        reviewedLimitsApplied:false,fullMemoryQualification:false};
}
module.exports={procSample,statIdentity,runMemoryPilot};
