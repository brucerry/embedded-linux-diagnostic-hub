'use strict';
const a=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {createHash}=require('node:crypto'), {execFile}=require('node:child_process');
const call=require('node:util').promisify(execFile);
const sha=b=>createHash('sha256').update(b).digest('hex');

function withOwnedJournal(work,id) {
    a.match(id,/^[a-zA-Z0-9_-]{1,128}$/);
    const root=path.resolve(work);
    for(const p of [root,path.join(root,'profile'),path.join(root,'profile','captures-v1'),
        path.join(root,'profile','captures-v1',id)]) {
        const s=fs.lstatSync(p);
        a.ok(s.isDirectory()&&s.uid===process.getuid()&&(s.mode&0o077)===0);
        a.equal(fs.realpathSync(p),p);
    }
    const journal=path.join(root,'profile','captures-v1',id,'raw.jsonl');
    const fd=fs.openSync(journal,fs.constants.O_RDWR|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    try {
        const s=fs.fstatSync(fd);
        a.ok(s.isFile()&&s.uid===process.getuid()&&s.nlink===1&&s.size>0&&s.size<2*1024**2);
        const contents=fs.readFileSync(fd);
        const offset=contents.indexOf(10)+1;
        a.ok(offset>0&&contents[offset]===123&&contents.indexOf(10,offset)>offset);
        const writeByte=byte=>{
            a.equal(fs.writeSync(fd,Buffer.from([byte]),0,1,offset),1);
            fs.fsyncSync(fd);
        };
        return {originalHash:sha(contents), journal, corrupt:()=>writeByte(33),
            close(){try {writeByte(123);a.equal(sha(fs.readFileSync(journal)),sha(contents));}
                finally {fs.closeSync(fd);}}};
    } catch(e){fs.closeSync(fd);throw e;}
}

async function prepareCapture(page,expect) {
    a.equal(new URL(page.url()).protocol,'app:');
    const row=await require('./capture-export-pilot.cjs').createStorageCapture(page);
    await page.getByRole('button',{name:'Automation',exact:true}).click({timeout:4000});
    const flow=page.getByRole('region',{name:'Automation',exact:true});
    await flow.getByRole('navigation',{name:'Automation setup steps'}).getByRole('button',{name:/Connection/}).click({timeout:4000});
    await flow.getByLabel('Automation transport',{exact:true}).selectOption('serial',{timeout:4000});
    const results=flow.locator('[aria-label="Stored Serial captures"]');
    await expect(results.getByText('Owned storage fixture',{exact:true})).toBeVisible({timeout:6000});
    return {row,results};
}
async function captureDeleteControl(page,expect,work) {
    const {row}=await prepareCapture(page,expect);
    const retired=await page.evaluate(id=>window.diagnosticHub.captureStorage({op:'delete',id}),row.id);
    a.equal(retired.ok,true);
    a.ok(!fs.readdirSync(work).some(name=>/^capture-.*\.json$|^\.diagnostic-hub-export-/.test(name)));
    return {captureId:row.id,captureDeleted:true,captureReadbackVerified:true,noExport:true,sampleBytes:row.bytes};
}
async function checkExportFailure(page,expect,identity,work,env,checkpoint=async()=>{},ordinal=1) {
    a.ok(Number.isInteger(ordinal)&&ordinal>=1&&ordinal<=6);
    const previous=`capture-${ordinal*2-1}.json`, retryFile=`capture-${ordinal*2}.json`;
    await checkpoint('before-capture');
    const {row,results}=await prepareCapture(page,expect);
    const invoke=async name=>{
        await results.getByRole('button',{name:'Download QA results',exact:true}).click({timeout:4000});
        await call('/usr/bin/python3',['-IB',path.join(__dirname,'display-guard.py'),'--check-only'],
            {encoding:'utf8',maxBuffer:8192,timeout:7000,env});
        await call('/usr/bin/python3',['-IB',path.join(__dirname,'save-dialog.py'),
            String(identity.mainPid),path.join(work,name),'save'],
            {encoding:'utf8',maxBuffer:8192,timeout:12000,env:{
                ...env,HUB_TEST_WORK:path.dirname(work),HUB_ROUNDTRIP_ROOT:path.dirname(work)}});
    };
    const verify=async name=>JSON.parse((await call(process.execPath,[
        path.join(__dirname,'verify-export.cjs'),path.join(work,name),'verify',row.id,String(row.bytes)],
        {encoding:'utf8',maxBuffer:4096,timeout:15000})).stdout);
    await invoke(previous);
    await expect(results.getByText('Export saved.',{exact:true})).toBeVisible({timeout:15000});
    const before=await verify(previous);
    await checkpoint('prior-export-saved');
    const owned=withOwnedJournal(work,row.id), denied=path.join(work,retryFile);
    try {
        owned.corrupt();
        a.notEqual(sha(fs.readFileSync(owned.journal)),owned.originalHash);
        await checkpoint('damage-present');
        await invoke(retryFile);
        await expect(results.getByText('Export did not complete; stored captures are retained.',{exact:true}))
            .toBeVisible({timeout:15000});
        await expect(results.getByText('Owned storage fixture',{exact:true})).toBeVisible({timeout:4000});
        a.equal(fs.existsSync(denied),false);
        a.ok(!fs.readdirSync(work).some(name=>name.startsWith('.diagnostic-hub-export-')));
        await checkpoint('failure-settled');
    } finally { owned.close(); }
    await checkpoint('journal-restored');
    await invoke(retryFile);
    await expect(results.getByText('Export saved.',{exact:true})).toBeVisible({timeout:15000});
    const retry=await verify(retryFile), after=await verify(previous);
    a.equal(after.fileDigest,before.fileDigest);
    a.equal(retry.digest,before.digest);
    await checkpoint('retry-verified');
    const retired=await page.evaluate(id=>window.diagnosticHub.captureStorage({op:'delete',id}),row.id);
    a.equal(retired.ok,true);
    const catalog=await page.evaluate(()=>window.diagnosticHub.captureStorage({op:'page',limit:50}));
    a.equal(catalog.ok,true);a.deepEqual(catalog.value.records,[]);
    await checkpoint('capture-deleted');
    return {captureId:row.id,priorExportUnchanged:true,refusedWithNoPartialFile:true,journalRestored:true,
        retryVerified:true,captureDeleted:true,sampleBytes:row.bytes,fullMemoryQualification:false};
}
module.exports={withOwnedJournal,checkExportFailure,captureDeleteControl};
