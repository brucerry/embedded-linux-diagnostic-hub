'use strict';
const a=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {execFile}=require('node:child_process'), call=require('node:util').promisify(execFile);

async function verifyResults(page,expect,identity,work,env) {
    a.equal(new URL(page.url()).protocol,'app:');
    const control=require('./capture-export-pilot.cjs');
    const row=await control.createStorageCapture(page);
    await page.getByRole('button',{name:'Automation',exact:true}).click({timeout:4000});
    const flow=page.getByRole('region',{name:'Automation',exact:true});
    await flow.getByRole('navigation',{name:'Automation setup steps'})
        .getByRole('button',{name:/Connection/}).click({timeout:4000});
    await flow.getByLabel('Automation transport',{exact:true}).selectOption('serial',{timeout:4000});
    const results=flow.locator('[aria-label="Stored Serial captures"]');
    await expect(results.getByText('Owned storage fixture',{exact:true})).toBeVisible({timeout:6000});
    const begin=async name=>{
        await results.getByRole('button',{name:'Download QA results',exact:true}).click({timeout:4000});
        await call('/usr/bin/python3',['-IB',path.join(__dirname,'display-guard.py'),'--check-only'],
            {encoding:'utf8',maxBuffer:8192,timeout:7000,env});
        await call('/usr/bin/python3',['-IB',path.join(__dirname,'save-dialog.py'),
            String(identity.mainPid),path.join(work,name),'save'],
            {encoding:'utf8',maxBuffer:8192,timeout:12000,env:{
                ...env,HUB_TEST_WORK:path.dirname(work),HUB_ROUNDTRIP_ROOT:path.dirname(work)}});
    };
    const notice=(s)=>results.getByText(s,{exact:true});
    const waitFor=(phase)=>expect.poll(()=>fs.existsSync(path.join(work,phase+'.ready')),
        {timeout:6000}).toBe(true);
    const temporary=()=>fs.readdirSync(work).filter(name=>name.startsWith('.diagnostic-hub-export-'));
    const fileA=path.join(work,'cancel-mid.json'), fileB=path.join(work,'cancel-late.json');
    const go=phase=>fs.closeSync(fs.openSync(path.join(work,phase+'.continue'),'wx',0o600));
    const cancel=results.getByRole('button',{name:'Cancel export',exact:true});
    await begin('cancel-mid.json');
    await waitFor('mid-write');
    const temp=temporary();
    a.equal(temp.length,1);
    a.ok(fs.statSync(path.join(work,temp[0])).size>0);
    a.equal(fs.existsSync(fileA),false);
    try {
        await cancel.click({timeout:4000});
        await expect(notice('Cancellation requested. Waiting for export cleanup…')).toBeVisible({timeout:4000});
    } finally { go('mid-write'); }
    await expect(notice('Export cancelled before saving.')).toBeVisible({timeout:8000});
    a.deepEqual(temporary(),[]);
    a.equal(fs.existsSync(fileA),false);
    await expect(results.getByText('Owned storage fixture',{exact:true})).toBeVisible({timeout:4000});

    await begin('cancel-late.json');
    await waitFor('commit-admitted');
    try {
        await cancel.click({timeout:4000});
        await expect(notice('Too late to cancel. Waiting for the save result…')).toBeVisible({timeout:4000});
        a.equal(fs.existsSync(fileB),false);
    } finally { go('commit-admitted'); }
    await expect(notice('Export saved.')).toBeVisible({timeout:8000});
    a.deepEqual(temporary(),[]);
    const verify=JSON.parse((await call(process.execPath,[
        path.join(__dirname,'verify-export.cjs'),fileB,'verify',row.id,String(row.bytes)],
        {encoding:'utf8',maxBuffer:4096,timeout:15000})).stdout);
    a.match(verify.fileDigest,/^[a-f0-9]{64}$/);
    const retired=await page.evaluate(id=>window.diagnosticHub.captureStorage({op:'delete',id}),row.id);
    a.equal(retired.ok,true);
    return {midWriteCancel:true,cancelledDestinationAbsent:true,temporaryRemoved:true,
        lateRequestAcknowledged:true,completedOutputVerified:true,captureDeleted:true,
        diagnosticOverlay:true,releaseQualified:false};
}
module.exports={verifyResults};
