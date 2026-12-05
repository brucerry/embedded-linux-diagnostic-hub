'use strict';
const a = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {once} = require('node:events');
const fs = require('node:fs');
const {constants} = fs;
const path = require('node:path');
const ASAR = '3101d435dbccf88160b7e3cf154405cc9ccdf5eb08d1ac561644ae88a6dc657d';

function digest(file) {
    const fd = fs.openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const s = fs.fstatSync(fd);
        a.ok(s.isFile() && s.size > 0 && s.size <= 200 * 2 ** 20);
        const hash = createHash('sha256');
        let count = 0, n;
        const b = Buffer.alloc(2 ** 20);
        while ((n = fs.readSync(fd, b, 0, b.length, null))) {
            count += n;
            a.ok(count <= s.size);
            hash.update(b.subarray(0, n));
        }
        const after = fs.fstatSync(fd);
        a.deepEqual([count,after.mtimeMs,after.ctimeMs],[s.size,s.mtimeMs,s.ctimeMs]);
        return hash.digest('hex');
    } finally { fs.closeSync(fd); }
}

function admit(identity, image, mount, work, mountType, asar) {
    a.equal(identity.version,'0.6.0');
    a.equal(identity.image,image);
    a.equal(identity.packaged,true);
    a.equal(identity.rendererSandbox,true);
    a.equal(identity.bypass,false);
    a.ok(Number.isSafeInteger(identity.mainPid) && identity.mainPid > 1);
    a.ok(Number.isSafeInteger(identity.rendererPid) && identity.rendererPid > 1 && identity.rendererPid !== identity.mainPid);
    a.equal(path.dirname(mount),work);
    a.ok(path.basename(mount).startsWith('.mount_'));
    // AppImage's FUSE subtype on the hosted image includes the full executable name.
    a.ok(mountType === 'fuse' || mountType === 'fuse.Diagnostic-Hub-linux-x64.AppImage',
        'Mount did not report the expected AppImage FUSE filesystem');
    a.equal(asar,ASAR);
}

function fsType(mount) {
    try { return execFileSync('/usr/bin/findmnt',['--mountpoint',mount,'-nro','FSTYPE'],{encoding:'utf8',timeout:2000}).trim(); }
    catch (e) { if(e.status === 1 && !e.signal && !e.stdout) return ''; throw e; }
}

async function main(args) {
    const option=args[4];
    const indexSeed=option==='--index-seed', indexReopen=option==='--index-reopen';
    const reopening=['--reopen-normal','--reopen-forced'].includes(option);
    const indexProof=indexSeed||indexReopen;
    const index=require('./index-reopen.cjs');
    a.ok(args.length===4 || (args.length===5 && ['--memory-pilot','--capture-export-pilot','--export-failure','--repeat-normal','--repeat-forced','--index-seed'].includes(option))
        || (args.length===6 && (reopening||indexReopen)));
    const memoryPilot=option==='--memory-pilot', capturePilot=option==='--capture-export-pilot';
    const exportFailure=option==='--export-failure';
    const mode=['--repeat-forced','--reopen-forced'].includes(option)?'forced':
        ['--repeat-normal','--reopen-normal'].includes(option)?'normal':null;
    const [root,image,work]=args.slice(0,3).map(p=>fs.realpathSync(p));
    const expected = args[3];
    a.notEqual(process.getuid(),0);
    a.match(expected,/^[a-f0-9]{64}$/);
    a.equal(digest(image),expected);
    const { _electron, expect } = require(path.join(root,'node_modules/@playwright/test'));
    const env = {PATH:'/usr/bin:/bin', LANG:'C.UTF-8', DISPLAY:process.env.DISPLAY,
        XAUTHORITY:process.env.XAUTHORITY, HOME:work, TMPDIR:work, XDG_CONFIG_HOME:path.join(work,'config'),
        XDG_CACHE_HOME:path.join(work,'cache'), XDG_DATA_HOME:path.join(work,'data'),
        XDG_RUNTIME_DIR:path.join(work,'xdg')};
    a.ok(env.DISPLAY && env.XAUTHORITY);
    if(!reopening&&!indexReopen) fs.mkdirSync(env.XDG_RUNTIME_DIR,{mode:0o700});
    const profile=path.join(work,'profile');
    const {admitReopen,checkCatalog}=require('./reopen-export.cjs');
    let prior=null;
    if(reopening){
        const receipt=fs.realpathSync(args[5]);
        a.equal(receipt,path.join(path.dirname(work),'gui-'+mode+'.json'));
        prior=admitReopen(JSON.parse(fs.readFileSync(receipt,'utf8')),mode,expected);
        a.equal(fs.realpathSync(profile),profile);
        const stat=fs.statSync(profile);
        a.ok(stat.isDirectory()&&stat.uid===process.getuid());
        a.equal(String(stat.ino),prior.profileInode);
    }
    let indexPrior;
    if(indexReopen) {
        const receipt=fs.realpathSync(args[5]);
        a.equal(path.dirname(receipt),path.dirname(work));
        a.match(path.basename(receipt),/^index-before-reopen-[12]\.json$/);
        indexPrior=JSON.parse(fs.readFileSync(receipt,'utf8'));
        index.preOpen(work,indexPrior,expected);
        a.equal(path.basename(receipt),'index-before-reopen-'+indexPrior.ordinal+'.json');
    }
    const appArgs=[`--user-data-dir=${work}/profile`];
    if(capturePilot||mode||exportFailure||indexProof){
        Object.assign(env,{XDG_SESSION_TYPE:'x11',GTK_USE_PORTAL:'0',
            DBUS_SESSION_BUS_ADDRESS:'unix:path='+path.join(env.XDG_RUNTIME_DIR,'absent-bus'),HUB_TEST_WORK:work});
        execFileSync('/usr/bin/python3',['-IB',path.join(__dirname,'display-guard.py'),'--check-only'],{env,timeout:5000});
        process.chdir(work);
        appArgs.push('--ozone-platform=x11','--xdg-portal-required-version=999');
    }

    if(mode==='forced') appArgs.push('--js-flags=--expose-gc');
    const app = await _electron.launch({executablePath:image,args:appArgs,
        env,chromiumSandbox:true,timeout:30000});
    const child = app.process();
    const exit = child.exitCode===null && child.signalCode===null ? once(child,'exit') : Promise.resolve([child.exitCode,child.signalCode]);
    try {
        const page=await app.firstWindow();
        await expect(page.getByRole('heading',{name:'Device overview'})).toBeVisible({timeout:10000});
        const identity=await app.evaluate(({app,BrowserWindow})=>{
            const window=BrowserWindow.getAllWindows()[0];
            return {version:app.getVersion(),packaged:app.isPackaged,image:process.env.APPIMAGE,mount:process.env.APPDIR,
                mainPid:process.pid,rendererPid:window?.webContents.getOSProcessId(),
                rendererSandbox:window?.webContents.getLastWebPreferences()?.sandbox,
                bypass:process.argv.some(x=>['--no-sandbox','--disable-setuid-sandbox'].includes(x.split('=')[0]))};
        });
        const mount=fs.realpathSync(identity.mount);
        a.equal(path.dirname(mount),work);
        const mountType=fsType(mount);
        admit(identity,image,mount,work,mountType,digest(path.join(mount,'resources/app.asar')));
        const pilot=memoryPilot ? await require('./memory-pilot.cjs').runMemoryPilot(app,page,expect,identity) : null;
        const capture= capturePilot ? await require('./capture-export-pilot.cjs').captureExportPilot(app,page,expect,identity,work,env) : null;
        let exportFailureEvidence=null, exportRecoveryMemory=null, helperMemory=null;
        if(exportFailure) {
            const {startExportRecoveryMemory}=require('./export-recovery-memory.cjs');
            const monitor=startExportRecoveryMemory([identity.mainPid,identity.rendererPid],()=>app.evaluate(
                ({BrowserWindow})=>[process.pid,BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId()]));
            const {observeHelpers}=require('./helper-probe.cjs');
            const owners={main:identity.mainPid,renderer:identity.rendererPid};
            const snapshot=()=>app.evaluate(({app})=>app.getAppMetrics()
                .map(({pid,type,creationTime})=>({pid,type,creationTime})));
            const helpers=[];
            const checkpoint=async stage=>{
                await monitor.checkpoint(stage);
                let result;
                try {result=await observeHelpers(snapshot,owners);}
                catch(error) {throw Error('helper observation at '+stage+': '+error.message,{cause:error});}
                helpers.push({stage,...result});
            };
            exportFailureEvidence=await require('./export-failure.cjs').checkExportFailure(
                page,expect,identity,work,env,checkpoint);
            exportRecoveryMemory=monitor.finish();
            a.deepEqual(helpers.map(r=>r.stage),exportRecoveryMemory.rows.map(r=>r.stage));
            a.ok(helpers.some(r=>r.sampled.some(s=>!s.primary)),'No app-reported helper observed');
            helperMemory={scope:'electron-reported-app-processes',rows:helpers,
                allDescendantsVerified:false,reviewedLimitsApplied:false,fullMemoryQualification:false};
        }
        let repeated=null,reopenEvidence=null;
        const catalog=()=>page.evaluate(async()=>{
            const l=await window.diagnosticHub.captureStorage({op:'page',limit:50});
            if(!l.ok) throw Error('capture catalog unavailable');
            return l.value.records.map(row=>row.id);
        });
        let indexReceipt;
        const indexMemory=indexProof?require('./index-memory.cjs').start(
            {main:identity.mainPid,renderer:identity.rendererPid},
            ()=>app.evaluate(({app})=>app.getAppMetrics()
                .map(({pid,type,creationTime})=>({pid,type,creationTime}))),
        ):null;
        await indexMemory?.checkpoint('before-native-capture-access');
        if(indexSeed) {
            const row=await require('./capture-export-pilot.cjs').createStorageCapture(page);
            a.deepEqual(await catalog(),[row.id]);
            a.equal(index.indexes(work).length,1);
            await indexMemory.checkpoint('after-catalog-open');
            await indexMemory.checkpoint('after-content-read');
            indexReceipt={phase:'seed',id:row.id,evidence:index.snapshot(work,row.id),
                profileInode:index.ownedDirectory(profile)};
        }
        if(indexReopen) {
            index.verifyOpen(work,indexPrior,await catalog());
            await indexMemory.checkpoint('after-catalog-open');
            const bytes=await page.evaluate(async id=>{
                const call=async request=>{
                    const reply=await window.diagnosticHub.captureStorage(request);
                    if(!reply.ok)throw Error('Stored capture could not be read.');
                    return reply.value;
                };
                const {handle}=await call({op:'read',id});
                let n=0, frames=0, matched=false;
                try{
                    for(let step=0;step<68;step++){
                        const reply=await call({op:'pull',handle});
                        for(const item of reply.events){
                            if(item.type==='metadata'){
                                if(item.capture.id!==id) throw Error('Capture identity mismatch.');
                                matched=true;
                            }else{
                                if(!item.frame.bytes.every(b=>b===65) || item.frame.observation!==frames++)
                                    throw Error('Reopened capture bytes changed.');
                                n+=item.frame.bytes.length;
                            }
                        }
                        if(reply.done){
                            if(!matched || frames!==66 || n!==1024*1024) throw Error('Incomplete reopened capture proof.');
                            return n;
                        }
                    }
                    throw Error('Reopened capture iteration bound exceeded.');
                }finally{await call({op:'return',handle});}
            },indexPrior.id);
            a.equal(bytes,1024*1024);
            await indexMemory.checkpoint('after-content-read');
            indexReceipt={phase:'reopen',staleRemoved:true,oneNewIndex:true,contentUnchanged:true,
                profileReused:true,profileInode:index.ownedDirectory(profile),ordinal:indexPrior.ordinal,bytesRead:bytes};
        }
        if(reopening){
            const shape=await page.evaluate(()=>typeof globalThis.gc);
            a.equal(shape,mode==='forced'?'function':'undefined');
            checkCatalog(await catalog(),prior);
            for(const record of prior.cycles) {
                a.equal(digest(path.join(work,'capture-'+record.ordinal+'.json')),record.result.exportDigest);
            }
            const deleted=await page.evaluate(id=>window.diagnosticHub.captureStorage({op:'delete',id}),prior.controlId);
            a.equal(deleted.ok,true);
            a.deepEqual(await catalog(),[]);
            reopenEvidence={mode,profileReused:true,controlRecovered:true,clearedCapturesAbsent:true,
                exportsUnchanged:true,controlRemoved:true};
        } else if(mode){
            const {procSample}=require('./memory-pilot.cjs');
            const pids=[identity.mainPid,identity.rendererPid];
            const starts=pids.map(pid=>procSample(pid).start);
            const protocol=mode==='forced'?await page.context().newCDPSession(page):null;
            try {
                repeated=await require('./repeat-export.cjs').runRepeatedExport(mode,{
                    inspectGc:async()=>({main:await app.evaluate(()=>typeof globalThis.gc),
                        renderer:await page.evaluate(()=>typeof globalThis.gc)}),
                    cycle:ordinal=>require('./capture-export-pilot.cjs').captureExportPilot(
                        app,page,expect,identity,work,env,{mode,ordinal}),
                    returnOverview:async()=>{
                        await page.getByRole('button',{name:'Overview',exact:true}).click({timeout:4000});
                        await expect(page.getByRole('heading',{name:'Device overview'})).toBeVisible({timeout:4000});
                    },
                    settle:()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))),
                    forceMainGc:()=>app.evaluate(()=>globalThis.gc()),
                    forceRendererGc:()=>protocol.send('HeapProfiler.collectGarbage'),
                    checkpoint:async()=>{
                        const active=await app.evaluate(({BrowserWindow})=>[process.pid,
                            BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId()]);
                        a.deepEqual(active,pids);
                        return pids.map((pid,i)=>procSample(pid,starts[i]).rssBytes);
                    }
                });
            } finally { if(protocol) await protocol.detach(); }
            const control=await require('./capture-export-pilot.cjs').createStorageCapture(page);
            repeated.controlId=control.id;
            repeated.profileInode=String(fs.statSync(profile).ino);
            checkCatalog(await catalog(),repeated);
        }
        await indexMemory?.checkpoint('before-native-close');
        await app.close();
        a.deepEqual(await exit,[0,null]);
        for(let i=0;i<50&&fsType(mount);i++) await new Promise(r=>setTimeout(r,50));
        a.equal(fsType(mount),'');
        a.equal(digest(image),expected);
        if(indexSeed) index.verifyClosed(work,indexReceipt);
        if(indexReopen) {
            index.verifyClosed(work,indexPrior);
            indexReceipt.newIndexRemovedOnClose=true;
        }
        if(indexProof) {
            console.log(JSON.stringify({...indexReceipt,indexMemory:indexMemory.finish(),
                artifactSHA256:expected,asarSHA256:ASAR,
                normalExit:true,chromiumSandboxEnabled:true,mountReleased:true,releaseAcceptance:false,
                indexedDbVersionchangeQualified:false,packagedMemoryQualified:false}));
            return;
        }
        const exportRecoveryJoin=exportFailureEvidence
            ? require('./export-memory-join.cjs').join({
                artifact:expected,asar:ASAR,failure:exportFailureEvidence,
                phases:exportRecoveryMemory,helpers:helperMemory,exit:await exit,
                mountReleased:!fsType(mount),sandbox:identity.rendererSandbox===true&&identity.bypass===false,
            })
            : null;
        console.log(JSON.stringify({kind:'same-job-appimage-gui',artifactSHA256:expected,asarSHA256:ASAR,
            filesystem:mountType,normalExit:true,chromiumSandboxEnabled:true,mountReleased:true,
            releaseAcceptance:false,fullMemoryQualification:false,memoryPilot:pilot,captureExportPilot:capture,repeatedExportPilot:repeated,reopenEvidence,exportFailureEvidence,exportRecoveryMemory,helperMemory,exportRecoveryJoin}));
    } finally { if(child.exitCode===null && child.signalCode===null) await app.close(); }
}

module.exports={digest,admit,ASAR};
if(require.main===module) main(process.argv.slice(2)).catch(e=>{
    console.error('same-job GUI check rejected:',e.message);
    process.exitCode=1;
});
