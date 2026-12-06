'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFile}=require('node:child_process');
const call=require('node:util').promisify(execFile);
const {setTimeout:sleep}=require('node:timers/promises');
const deadline=10000;
async function runResultsCancel({app,page,expect,identity,work,env,stage,quitMode,failureMode,cleanupMode,exit,tailMode=false}){
    a.equal(new URL(page.url()).protocol,'app:');
    const dir=fs.realpathSync(work);
    a.equal(dir,work);
    const destination=path.join(dir,'cancelled.json'),retry=path.join(dir,'capture-1.json');
    const temps=()=>fs.readdirSync(dir).filter(name=>name.startsWith('.diagnostic-hub-export-'));
    a.ok(!fs.existsSync(destination)&&!fs.existsSync(retry));a.deepEqual(temps(),[]);
    if(tailMode)stage('tail-seed-start');
    const {createStorageCapture}=require('./capture-export-pilot.cjs');
    const capture=await createStorageCapture(page,tailMode);
    // Complete both direct storage writes before Results mounts and takes its page snapshot.
    const decoy=tailMode && !failureMode ? await createStorageCapture(page) : null;
    if(tailMode)stage('tail-seed-ready');
    await page.getByRole('button',{name:'Automation',exact:true}).click({timeout:4000});
    const flow=page.getByRole('region',{name:'Automation',exact:true});
    await flow.getByRole('navigation',{name:'Automation setup steps'}).getByRole('button',{name:/Connection/}).click({timeout:4000});
    await flow.getByLabel('Automation transport',{exact:true}).selectOption('serial',{timeout:4000});
    const results=flow.locator('[aria-label="Stored Serial captures"]');
    await expect(results.getByText('Owned storage fixture',{exact:true})).toHaveCount(decoy?2:1,{timeout:6000});
    const largeTail=tailMode && !failureMode ? await require('./packaged-tail-search.cjs').run({page,expect,results,identity,work,env,capture,decoy,stage}) : null;
    const invoke=async file=>{
        await results.getByRole('button',{name:'Download QA results',exact:true}).click({timeout:4000});
        await call('/usr/bin/python3',['-IB',path.join(__dirname,'display-guard.py'),'--check-only'],
            {encoding:'utf8',maxBuffer:8192,timeout:7000,env});
        await call('/usr/bin/python3',['-IB',path.join(__dirname,'save-dialog.py'),
            String(identity.mainPid),file,'save'],
            {encoding:'utf8',maxBuffer:8192,timeout:12000,env:{
                ...env,HUB_TEST_WORK:path.dirname(work),HUB_ROUNDTRIP_ROOT:path.dirname(work)}});
    };
    if(cleanupMode){
        const helper=path.join(__dirname,'owned-results-unlink-gate.cjs'),key='hub-owned-results-unlink-test';
        const verify=async file=>JSON.parse((await call(process.execPath,
            [path.join(__dirname,'verify-export.cjs'),file,'verify',capture.id,String(capture.bytes),...(tailMode?['tail33']:[])],
            {encoding:'utf8',maxBuffer:4096,timeout:15000})).stdout);
        await app.evaluate((_e,{dir,destination,key,helper})=>{
            const k=Symbol.for(key);if(globalThis[k])throw Error('Results unlink gate already installed');
            const load=process.getBuiltinModule('module').createRequire(process.execPath);
            globalThis[k]=load(helper).attach(load('original-fs'),dir,destination);
        },{dir,destination,key,helper});
        const state=()=>app.evaluate((_e,key)=>globalThis[Symbol.for(key)].state(),key);
        let witnessed;
        try{
            stage('results-save-confirmed');await invoke(destination);
            stage('results-cleanup-held');
            await expect.poll(async()=>(await state()).entered,{timeout:deadline}).toBe(true);
            a.deepEqual(await state(),{entered:true,released:false,calls:1,publishLinked:true});
            const [ownedTemp,...extra]=temps();a.ok(ownedTemp);a.deepEqual(extra,[]);
            const before=await verify(destination);
            if(cleanupMode==='cancel'){
                stage('results-ui-cancel');
                await results.getByRole('button',{name:'Cancel export',exact:true}).click({timeout:4000});
                await expect(results.getByText('Waiting for export cleanup…',{exact:true})).toBeVisible({timeout:4000});
            }
            stage('results-cleanup-release');
            await app.evaluate((_e,key)=>globalThis[Symbol.for(key)].unblock(),key);
            stage('results-cleanup-warning');
            await expect(results.getByText('Export saved, but a temporary copy could not be removed.',{exact:true})).toBeVisible({timeout:deadline});
            for(const t of ['Export cancelled.','Export did not complete; stored captures are retained.'])
                await expect(results.getByText(t,{exact:true})).toHaveCount(0,{timeout:4000});
            await expect(results.getByRole('button',{name:'Download QA results',exact:true})).toBeEnabled();
            a.deepEqual(await state(),{entered:true,released:true,calls:1,publishLinked:true});
            a.deepEqual(temps(),[ownedTemp]);a.deepEqual(await verify(destination),before);
            a.equal((await verify(path.join(dir,ownedTemp))).fileDigest,before.fileDigest);
            witnessed=before;
        }finally{
            if(app.process().exitCode===null&&app.process().signalCode===null)
                await app.evaluate((_e,key)=>{const k=Symbol.for(key);globalThis[k].restore();delete globalThis[k];},key);
        }
        stage('results-retry');await invoke(retry);
        await expect(results.getByText('Export saved.',{exact:true})).toBeVisible({timeout:deadline});
        a.deepEqual(await verify(retry),witnessed);
        a.deepEqual(await verify(destination),witnessed);
        return {cleanupMode,injectedCleanupError:'EACCES',warningShown:true,noFalseCancel:true,
            preservedCompleteFile:true,equalTemporaryLink:true,normalSecondSave:true,
            fullMemoryQualification:false};
    }
    const key='hub-owned-results-export-test';
    const helper=path.join(__dirname,'owned-results-export-gate.cjs');
    await app.evaluate((_electron,{dir,key,helper,injectEnospc})=>{
        const k=Symbol.for(key);if(globalThis[k])throw Error('Results gate already installed');
        const load=process.getBuiltinModule('module').createRequire(process.execPath);
        globalThis[k]=load(helper).attachHeldWriter(load('original-fs'),dir,{injectEnospc});
    },{dir,key,helper,injectEnospc:Boolean(failureMode)});
    const state=()=>app.evaluate((_e,key)=>globalThis[Symbol.for(key)].state(),key);
    let gateRestored=false;
    const restore=async()=>{
        await app.evaluate((_e,key)=>{const k=Symbol.for(key);globalThis[k].restore();delete globalThis[k];},key);
        gateRestored=true;
    };
    try{
        stage('results-save-confirmed');
        await invoke(destination);
        stage('results-writer-held');
        await expect.poll(async()=>(await state()).entered,{timeout:deadline}).toBe(true);
        a.equal((await state()).joined,false);
        a.equal(temps().length,1);
        a.equal(fs.existsSync(destination),false);
        if(quitMode!=='save'&&failureMode!=='plain'){
            stage('results-ui-cancel');
            await results.getByRole('button',{name:'Cancel export',exact:true}).click({timeout:4000});
            await expect(results.getByText('Waiting for export cleanup…',{exact:true})).toBeVisible({timeout:4000});
            await expect(results.getByRole('button',{name:'Download QA results',exact:true})).toBeDisabled();
            a.equal((await state()).joined,false);
        }
        if(quitMode){
            stage('results-quit-request');
            await app.evaluate(({app},key)=>{
                const owner=globalThis[Symbol.for(key)];
                owner.quitSeen=false;
                app.once('before-quit',()=>{owner.quitSeen=true;});
                app.quit();
            },key);
            await expect.poll(()=>app.evaluate((_e,key)=>globalThis[Symbol.for(key)].quitSeen,key),{timeout:deadline}).toBe(true);
            stage('results-quit-waiting');
            await sleep(250);
            a.equal(app.process().exitCode,null);a.equal(app.process().signalCode,null);
            a.deepEqual(await state(),{entered:true,released:false,joined:false,calls:1});
            a.equal(temps().length,1);a.equal(fs.existsSync(destination),false);
            stage('results-writer-release');
            await restore(); // Restore the hook and release the only owned write.
            let watchdog;
            try{
                a.deepEqual(await Promise.race([exit,new Promise((_,reject)=>{
                    watchdog=setTimeout(()=>reject(Error('Quit did not settle once export was released')),deadline);
                })]),[0,null]);
            }finally{clearTimeout(watchdog);}
            stage('results-quit-exit');
            a.deepEqual(temps(),[]);
            if(quitMode==='cancel')a.equal(fs.existsSync(destination),false);
            else await call(process.execPath,[path.join(__dirname,'verify-export.cjs'),destination,'verify',
                capture.id,String(capture.bytes),...(tailMode?['tail33']:[])],{encoding:'utf8',maxBuffer:4096,timeout:15000});
            return {quitMode,waitedForWriter:true,tempAbsent:true,approvedSaved:quitMode==='save',
                cancelledDestinationAbsent:quitMode==='cancel',fullMemoryQualification:false};
        }
        stage('results-writer-release');
        await app.evaluate((_e,key)=>globalThis[Symbol.for(key)].unblock(),key);
        if(failureMode){
            stage('results-export-error');
            await expect(results.getByText('Export did not complete; stored captures are retained.',{exact:true}))
                .toBeVisible({timeout:deadline});
            await expect(results.getByText(/ENOSPC/).first()).toBeVisible({timeout:4000});
            await expect(results.getByText('Export cancelled.',{exact:true})).toHaveCount(0,{timeout:4000});
            a.equal(await app.evaluate((_e,key)=>globalThis[Symbol.for(key)].failure(),key),'ENOSPC');
        }else await expect(results.getByText('Export cancelled.',{exact:true})).toBeVisible({timeout:deadline});
        a.deepEqual(await state(),{entered:true,released:true,joined:true,calls:1});
        a.deepEqual(temps(),[]);a.equal(fs.existsSync(destination),false);
        await expect(results.getByText('Owned storage fixture',{exact:true})).toBeVisible({timeout:4000});
    }finally{
        if(!gateRestored&&app.process().exitCode===null&&app.process().signalCode===null)await restore();
    }
    stage('results-retry');
    await invoke(retry);
    await expect(results.getByText('Export saved.',{exact:true})).toBeVisible({timeout:deadline});
    await call(process.execPath,[path.join(__dirname,'verify-export.cjs'),retry,'verify',capture.id,String(capture.bytes),...(tailMode?['tail33']:[])],
        {encoding:'utf8',maxBuffer:4096,timeout:15000});
    a.deepEqual(temps(),[]);a.equal(fs.existsSync(destination),false);a.ok(fs.lstatSync(retry).isFile());
    const deletion=await page.evaluate(id=>window.diagnosticHub.captureStorage({op:'delete',id}),capture.id);
    a.equal(deletion.ok,true);
    if(failureMode)return {failureMode,kernelError:'ENOSPC',failureNotCancelled:true,noPartialFile:true,
        normalRetry:true,captureUnchangedUntilDelete:true,payloadBytes:capture.bytes,fullMemoryQualification:false};
    return {explicitUiCancel:true,waitingBeforeWriterClose:true,noPartialFile:true,normalRetry:true,
        captureUnchangedUntilDelete:true,payloadBytes:capture.bytes,largeTail,fullMemoryQualification:false};
}
module.exports={runResultsCancel};
