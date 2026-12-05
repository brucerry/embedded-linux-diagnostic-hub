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
function cycleNames(ordinal) {
    a.ok(Number.isInteger(ordinal)&&ordinal>=1&&ordinal<=6);
    return [1,2,3].map(attempt=>`capture-${(ordinal-1)*3+attempt}.json`);
}
function exportActions(results,identity,work,env,row) {
    const invoke=async (name,action='save')=>{
        a.ok(['save','cancel'].includes(action));
        await results.getByRole('button',{name:'Download QA results',exact:true}).click({timeout:4000});
        await call('/usr/bin/python3',['-IB',path.join(__dirname,'display-guard.py'),'--check-only'],
            {encoding:'utf8',maxBuffer:8192,timeout:7000,env});
        await call('/usr/bin/python3',['-IB',path.join(__dirname,'save-dialog.py'),
            String(identity.mainPid),path.join(work,name),action],
            {encoding:'utf8',maxBuffer:8192,timeout:12000,env:{
                ...env,HUB_TEST_WORK:path.dirname(work),HUB_ROUNDTRIP_ROOT:path.dirname(work)}});
    };
    const verify=async name=>JSON.parse((await call(process.execPath,[
        path.join(__dirname,'verify-export.cjs'),path.join(work,name),'verify',row.id,String(row.bytes)],
        {encoding:'utf8',maxBuffer:4096,timeout:15000})).stdout);
    return {invoke,verify};
}
async function retireCapture(page,row,work) {
    const retired=await page.evaluate(id=>window.diagnosticHub.captureStorage({op:'delete',id}),row.id);
    a.equal(retired.ok,true);
    const catalog=await page.evaluate(()=>window.diagnosticHub.captureStorage({op:'page',limit:50}));
    a.equal(catalog.ok,true);a.deepEqual(catalog.value.records,[]);
    a.ok(!fs.readdirSync(work).some(name=>name.startsWith('.diagnostic-hub-export-')));
}
async function checkSuccessfulSaves(page,expect,identity,work,env,ordinal,format='json') {
    a.ok(['json','csv','markdown'].includes(format));
    const names=cycleNames(ordinal).map(name=>name.replace(/\.json$/,'.'+(format==='markdown'?'md':format)));
    const {row,results}=await prepareCapture(page,expect);
    const {invoke,verify:verifyJSON}=exportActions(results,identity,work,env,row);
    await results.getByLabel('Export format',{exact:true}).selectOption(format,{timeout:4000});
    const verify=format==='json'?verifyJSON:async name=>{
        a.equal(row.bytes,1048576);
        const fd=fs.openSync(path.join(work,name),fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
        try {
            const one=fs.fstatSync(fd);
            a.ok(one.isFile()&&one.uid===process.getuid()&&one.nlink===1&&one.size>0&&one.size<=8*1024**2);
            const bytes=fs.readFileSync(fd);
            const two=fs.fstatSync(fd);
            a.deepEqual([bytes.length,two.ino,two.mtimeMs,two.ctimeMs],[one.size,one.ino,one.mtimeMs,one.ctimeMs]);
            const raw=Buffer.alloc(row.bytes,65);
            const report=format==='markdown'?
                (await import('./markdown-owned-pilot.mjs')).verifyMarkdown(bytes,raw,{id:row.id,rawSHA256:sha(raw)}):
                (await import('./csv-owned-pilot.mjs')).verifyOwnedCsv(bytes,{id:row.id,bytes:row.bytes,sha256:sha(raw)});
            return {digest:report.rawSHA256,fileDigest:report.fileSHA256};
        } finally {fs.closeSync(fd);}
    };
    const proofs=[];
    for(const name of names) {
        a.ok(!fs.existsSync(path.join(work,name)));
        await invoke(name);
        await expect(results.getByText('Export saved.',{exact:true})).toBeVisible({timeout:15000});
        proofs.push(await verify(name));
    }
    a.equal(new Set(proofs.map(p=>p.digest)).size,1);
    a.equal((await verify(names[0])).fileDigest,proofs[0].fileDigest);
    await retireCapture(page,row,work);
    return {captureId:row.id,captureDeleted:true,threeSavesVerified:true,priorExportUnchanged:true,
        sampleBytes:row.bytes,dialogInvocations:proofs.length,format};
}
async function checkCancelledSave(page,expect,identity,work,env,ordinal) {
    const [first,cancelled,last]=cycleNames(ordinal);
    const {row,results}=await prepareCapture(page,expect);
    const {invoke,verify}=exportActions(results,identity,work,env,row);
    await invoke(first);
    await expect(results.getByText('Export saved.',{exact:true})).toBeVisible({timeout:15000});
    const before=await verify(first);
    await invoke(cancelled,'cancel');
    await expect(results.getByText('Export cancelled.',{exact:true})).toBeVisible({timeout:15000});
    await expect(results.getByText('Owned storage fixture',{exact:true})).toBeVisible({timeout:4000});
    const noCancelledOutput=()=>a.throws(()=>fs.lstatSync(path.join(work,cancelled)),{code:'ENOENT'});
    noCancelledOutput();
    a.ok(!fs.readdirSync(work).some(name=>name.startsWith('.diagnostic-hub-export-')));
    await invoke(last);
    await expect(results.getByText('Export saved.',{exact:true})).toBeVisible({timeout:15000});
    const replay=await verify(last);
    a.equal(replay.digest,before.digest);
    a.equal((await verify(first)).fileDigest,before.fileDigest);
    noCancelledOutput();
    await retireCapture(page,row,work);
    return {captureId:row.id,captureDeleted:true,priorExportUnchanged:true,
        cancelAcknowledged:true,noCancelledOutput:true,retryVerified:true,
        sampleBytes:row.bytes,dialogInvocations:3};
}
async function checkExportFailure(page,expect,identity,work,env,checkpoint=async()=>{},ordinal=1,distinctPaths=false) {
    a.ok(Number.isInteger(ordinal)&&ordinal>=1&&ordinal<=6);
    const [previous,failedFile,retryFile]=distinctPaths?cycleNames(ordinal):
        [`capture-${ordinal*2-1}.json`,`capture-${ordinal*2}.json`,`capture-${ordinal*2}.json`];
    await checkpoint('before-capture');
    const {row,results}=await prepareCapture(page,expect);
    const {invoke,verify}=exportActions(results,identity,work,env,row);
    await invoke(previous);
    await expect(results.getByText('Export saved.',{exact:true})).toBeVisible({timeout:15000});
    const before=await verify(previous);
    await checkpoint('prior-export-saved');
    const owned=withOwnedJournal(work,row.id), denied=path.join(work,failedFile);
    try {
        owned.corrupt();
        a.notEqual(sha(fs.readFileSync(owned.journal)),owned.originalHash);
        await checkpoint('damage-present');
        await invoke(failedFile);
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
    if(distinctPaths)a.equal(fs.existsSync(denied),false);
    await checkpoint('retry-verified');
    await retireCapture(page,row,work);
    await checkpoint('capture-deleted');
    return {captureId:row.id,priorExportUnchanged:true,refusedWithNoPartialFile:true,journalRestored:true,
        retryVerified:true,captureDeleted:true,sampleBytes:row.bytes,dialogInvocations:3,fullMemoryQualification:false};
}
module.exports={withOwnedJournal,checkExportFailure,checkSuccessfulSaves,checkCancelledSave,cycleNames};
