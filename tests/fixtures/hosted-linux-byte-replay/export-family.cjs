'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFile}=require('node:child_process'),call=require('node:util').promisify(execFile);
const {performance}=require('node:perf_hooks');
const {observeHelpers}=require('./helper-probe.cjs');
const formats=[['json','json'],['csv','csv'],['markdown','md'],['text','txt']];
const stages=['before-capture','after-capture',...formats.map(([f])=>'after-'+f),'after-cleanup'];
function verifyScope(rows){
    a.deepEqual(rows.map(r=>r.stage),stages);
    a.equal(rows[0].elapsedMs,0);
    let prior=[], maxHelpers=0;
    for(const [i,row] of rows.entries()){
        a.ok(Number.isSafeInteger(row.elapsedMs)&&row.elapsedMs>=0&&row.elapsedMs<=180000);
        if(i)a.ok(row.elapsedMs>=rows[i-1].elapsedMs);
        a.ok(row.sampled.length>=2&&row.sampled.length<=64);
        a.equal(new Set(row.sampled.map(p=>p.pid)).size,row.sampled.length);
        const owners=row.sampled.filter(p=>p.primary).sort((x,y)=>x.role.localeCompare(y.role,'en'));
        a.deepEqual(owners.map(x=>x.role),['main','renderer']);
        const identity=owners.map(p=>[p.role,p.pid,p.start,p.creationTime]);
        if(i)a.deepEqual(identity,prior);
        prior=identity;
        for(const p of row.sampled){
            a.ok(Number.isSafeInteger(p.pid)&&p.pid>1);
            a.match(p.start,/^[1-9][0-9]*$/);
            a.ok(Number.isSafeInteger(p.rssBytes)&&p.rssBytes>0);
        }
        maxHelpers=Math.max(maxHelpers,row.sampled.length-2);
    }
    a.ok(maxHelpers>0);
    return {checkpoints:rows.length,primaryIdentityStable:true,helpersObserved:true,
        allOwnersCovered:false,reviewedLimitsApplied:false,packagedMemoryQualified:false,releaseQualified:false};
}
async function run(app,page,expect,identity,work,env){
    a.equal(new URL(page.url()).protocol,'app:');
    const owners={main:identity.mainPid,renderer:identity.rendererPid};
    const snapshot=()=>app.evaluate(({app})=>app.getAppMetrics()
        .map(({pid,type,creationTime})=>({pid,type,creationTime})));
    const base=performance.now(), readings=[];
    const sample=async stage=>{
        const {sampled}=await observeHelpers(snapshot,owners);
        readings.push({stage,sampled,elapsedMs:readings.length?Math.round(performance.now()-base):0});
    };
    await sample('before-capture');
    const row=await require('./capture-export-pilot.cjs').createStorageCapture(page);
    await page.getByRole('button',{name:'Automation',exact:true}).click({timeout:4000});
    const flow=page.getByRole('region',{name:'Automation',exact:true});
    await flow.getByRole('navigation',{name:'Automation setup steps'})
        .getByRole('button',{name:/Connection/}).click({timeout:4000});
    await flow.getByLabel('Automation transport',{exact:true}).selectOption('serial',{timeout:4000});
    const results=flow.locator('[aria-label="Stored Serial captures"]');
    await expect(results.getByText('Owned storage fixture',{exact:true})).toBeVisible({timeout:6000});
    await sample('after-capture');
    const closed=[];
    for(const [format,ext] of formats){
        const out=path.join(work,'capture-family.'+ext);
        await results.getByLabel('Export format',{exact:true}).selectOption(format,{timeout:4000});
        await results.getByRole('button',{name:'Download QA results',exact:true}).click({timeout:4000});
        await call('/usr/bin/python3',['-IB',path.join(__dirname,'display-guard.py'),'--check-only'],
            {encoding:'utf8',maxBuffer:8192,timeout:7000,env});
        await call('/usr/bin/python3',['-IB',path.join(__dirname,'save-dialog-family.py'),
            String(identity.mainPid),out,'save'],{encoding:'utf8',maxBuffer:8192,timeout:12000,env:{
                ...env,HUB_TEST_WORK:path.dirname(work),HUB_ROUNDTRIP_ROOT:path.dirname(work)}});
        await expect(results.getByText('Export saved.',{exact:true})).toBeVisible({timeout:15000});
        a.ok(!fs.readdirSync(work).some(p=>p.startsWith('.diagnostic-hub-export-')));
        const verify=async ()=>JSON.parse((await call('/usr/bin/python3',['-IB',path.join(__dirname,'verify-family.py'),
            out,format,row.id],{encoding:'utf8',maxBuffer:4096,timeout:5000})).stdout);
        const x=await verify();a.equal(x.format,format);a.equal(x.contentBytes,1048576);
        a.equal(x.binaryExact,['json','csv'].includes(format));a.equal(x.utf8Projection,!x.binaryExact);
        a.match(x.fileSha256,/^[a-f0-9]{64}$/);
        closed.push({format,verify,before:x.fileSha256});
        await sample('after-'+format);
    }
    await page.evaluate(async id=>{
        const api=window.diagnosticHub.captureStorage;
        if(!(await api({op:'delete',id})).ok)throw Error('Fixture deletion refused');
        const result=await api({op:'page',limit:50});
        if(!result.ok||result.value.records.length)throw Error('Fixture catalog did not empty');
    },row.id);
    for(const x of closed) a.equal((await x.verify()).fileSha256,x.before);
    await sample('after-cleanup');
    return {formats:closed.map(x=>x.format),renderedContentVerified:true,outputsRetainedAfterCleanup:true,
        captureDeleted:true,readings,...verifyScope(readings)};
}
module.exports={run,verifyScope,stages};
