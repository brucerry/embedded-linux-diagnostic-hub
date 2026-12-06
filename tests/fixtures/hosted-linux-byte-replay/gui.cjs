'use strict';
const a = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {once} = require('node:events');
const fs = require('node:fs');
const {constants} = fs;
const path = require('node:path');
const {phaseFile,phaseWriter}=require('./console-cancel-phase.cjs');
const ASAR = '351499d70b0424d3851f8a274f5a7fc9941bbf290418fe69b102aadf6819fe73';

function digest(file,max=200*2**20) {
    const fd = fs.openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const s = fs.fstatSync(fd);
        a.ok(s.isFile() && s.size > 0 && s.size <= max);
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

async function attestLive({app,image,work,expected,builtExeHash,asar,root}) {
    a.match(expected,/^[a-f0-9]{64}$/);
    a.equal(digest(image),expected);
    const identity=await app.evaluate(({app,BrowserWindow})=>{
        const fs=process.getBuiltinModule("node:fs");
        const stat=fs.readFileSync("/proc/self/stat","utf8");
        const birth=stat.slice(stat.lastIndexOf(") ")+2).trim().split(/\s+/)[19];
        const window=BrowserWindow.getAllWindows()[0];
        return {version:app.getVersion(),packaged:app.isPackaged,image:process.env.APPIMAGE,mount:process.env.APPDIR,
            mainPid:process.pid,birth,appPath:app.getAppPath(),execPath:process.execPath,rendererPid:window?.webContents.getOSProcessId(),
            rendererSandbox:window?.webContents.getLastWebPreferences()?.sandbox,
            bypass:process.argv.some(x=>['--no-sandbox','--disable-setuid-sandbox'].includes(x.split('=')[0]))};
    });
    const mount=fs.realpathSync(identity.mount);
    a.equal(path.dirname(mount),work);
    const mountType=fsType(mount);
    admit(identity,image,mount,work,mountType,digest(path.join(mount,'resources/app.asar')));
    const mountedExecutable=path.join(mount,'diagnostic-hub');
    a.equal(identity.execPath,mountedExecutable);
    a.equal(identity.appPath,path.join(mount,'resources/app.asar'));
    const builtAsar=path.join(root,'release/linux-unpacked/resources/app.asar');
    a.equal(digest(builtAsar),ASAR,'independently pinned staged ASAR');
    for (const file of ['dist-electron/main.cjs','dist-electron/preload.cjs']) {
        const stagedHash=createHash('sha256').update(asar.extractFile(builtAsar,file)).digest('hex');
        a.equal(createHash('sha256').update(asar.extractFile(identity.appPath,file)).digest('hex'),stagedHash,file);
    }
    a.match(identity.birth,/^[0-9]+$/);
    const witnessed=JSON.parse(execFileSync('/usr/bin/python3',['-IB',path.join(__dirname,'witness.py'),
        String(identity.mainPid),identity.birth,mountedExecutable,builtExeHash],{encoding:'utf8',timeout:10000}));
    a.equal(witnessed.pid,identity.mainPid);
    a.equal(String(witnessed.start_tick),identity.birth);
    a.equal(witnessed.executable_sha256,builtExeHash);
    return Object.freeze({mount,mountType,pid:identity.mainPid,rendererPid:identity.rendererPid,startTick:identity.birth,
        packageSha256:expected,asarSha256:ASAR,executableSha256:builtExeHash});
}

async function main(args) {
    const option=args[4];
    const consoleArm=option==='--console-cancel'? 'cancel' : option==='--console-control' ? 'control' : null;
    const mark=consoleArm?phaseWriter(phaseFile(args[2])):()=>{};
    mark('arguments');
    const reopening=['--reopen-normal','--reopen-forced'].includes(option);
    a.ok(args.length===4 || (args.length===5 && ['--console-cancel','--console-control','--memory-pilot','--capture-export-pilot','--export-failure','--settled-export-recovery','--paired-export-recovery','--paired-save-control','--paired-save-cancel','--paired-save-csv','--paired-save-markdown','--native-export-family-timed','--native-export-role-smoke','--repeat-normal','--repeat-forced'].includes(option))
        || (args.length===6 && reopening));
    const memoryPilot=option==='--memory-pilot', capturePilot=option==='--capture-export-pilot';
    const exportFailure=option==='--export-failure';
    const settledExport=option==='--settled-export-recovery';
    const pairedArm=option==='--paired-export-recovery'?'export-recovery':option==='--paired-save-control'?'successful-save-control':
        option==='--paired-save-cancel'?'native-save-cancel':option==='--paired-save-csv'?'native-save-csv':option==='--paired-save-markdown'?'native-save-markdown':null;
    const roleSmoke=option==='--native-export-role-smoke';
    const nativeFamily=roleSmoke||option==='--native-export-family-timed';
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
    if(!reopening) fs.mkdirSync(env.XDG_RUNTIME_DIR,{mode:0o700});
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
    const appArgs=[`--user-data-dir=${work}/profile`];
    if(capturePilot||mode||exportFailure||settledExport||pairedArm||nativeFamily||consoleArm){
        Object.assign(env,{XDG_SESSION_TYPE:'x11',GTK_USE_PORTAL:'0',
            DBUS_SESSION_BUS_ADDRESS:'unix:path='+path.join(env.XDG_RUNTIME_DIR,'absent-bus'),HUB_TEST_WORK:work});
        execFileSync('/usr/bin/python3',['-IB',path.join(__dirname,'display-guard.py'),'--check-only'],{env,timeout:5000});
        process.chdir(work);
        appArgs.push('--ozone-platform=x11','--xdg-portal-required-version=999');
    }

    if(mode==='forced') appArgs.push('--js-flags=--expose-gc');
    mark('launch');
    const app = await _electron.launch({executablePath:image,args:appArgs,
        env,chromiumSandbox:true,timeout:30000});
    const child = app.process();
    const exit = child.exitCode===null && child.signalCode===null ? once(child,'exit') : Promise.resolve([child.exitCode,child.signalCode]);
    try {
        mark('first-window');
        const page=await app.firstWindow();
        await expect(page.getByRole('heading',{name:'Device overview'})).toBeVisible({timeout:10000});
        mark('overview');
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
        const catalog=()=>page.evaluate(async()=>{
            const l=await window.diagnosticHub.captureStorage({op:'page',limit:50});
            if(!l.ok) throw Error('capture catalog unavailable');
            return l.value.records.map(row=>row.id);
        });
        let settledRecovery=null,pairedRecovery=null,nativeFamilyDiagnostic=null,timedAdmission=null;
        if(settledExport||pairedArm||nativeFamily) {
            const {runSettledRecovery}=require('./settled-recovery.cjs');
            const {procSample}=require('./memory-pilot.cjs');
            const {observeHelpers}=require('./helper-probe.cjs');
            const {describeTreeComparison}=require('./os-census.cjs');
            const owners={main:identity.mainPid,renderer:identity.rendererPid};
            const snapshot=()=>app.evaluate(({app})=>app.getAppMetrics()
                .map(({pid,type,creationTime})=>({pid,type,creationTime})));
            a.ok(fs.existsSync('/proc/'+owners.main+'/task/'+owners.main+'/children'));
            const liveIdentity=async()=>{
                const pids=await app.evaluate(({BrowserWindow})=>[process.pid,
                    BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId()]);
                a.deepEqual(pids,[owners.main,owners.renderer]);
                return pids.map(pid=>({pid,start:procSample(pid).start}));
            };
            a.equal(await page.evaluate(()=>typeof globalThis.gc),'undefined');
            a.equal(await app.evaluate(()=>typeof globalThis.gc),'undefined');
            const hooks={
                cycle:ordinal=>{
                    const x=require('./export-failure.cjs');
                    if(pairedArm==='successful-save-control') return x.checkSuccessfulSaves(page,expect,identity,work,env,ordinal);
                    if(pairedArm==='native-save-markdown') return x.checkSuccessfulSaves(page,expect,identity,work,env,ordinal,'markdown');
                    if(pairedArm==='native-save-csv') return x.checkSuccessfulSaves(page,expect,identity,work,env,ordinal,'csv');
                    if(pairedArm==='native-save-cancel') return x.checkCancelledSave(page,expect,identity,work,env,ordinal);
                    return x.checkExportFailure(page,expect,identity,work,env,async()=>{},ordinal,Boolean(pairedArm));
                },
                identity:liveIdentity,
                quiescent:async()=>{
                    a.deepEqual(await catalog(),[]);
                    await page.getByRole('button',{name:'Overview',exact:true}).click({timeout:4000});
                    await expect(page.getByRole('heading',{name:'Device overview'})).toBeVisible({timeout:10000});
                    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
                },
                measure:()=>describeTreeComparison(owners.main,async()=>(await observeHelpers(snapshot,owners)).sampled,
                    undefined,undefined,undefined,pairedArm?require('./pss.cjs').sample:undefined,nativeFamily?owners:undefined),
            };
            if(nativeFamily) {
                hooks.cycle=require('./native-soak-save.cjs').nativeSaveCase(page,expect,identity,work,env);
                const builtExeHash=digest(path.join(root,'release/linux-unpacked/diagnostic-hub'),1024**3);
                const asar=require(path.join(root,'node_modules/@electron/asar'));
                a.equal(typeof asar.extractFile,'function');
                const live=()=>attestLive({app,image,work,expected,builtExeHash,asar,root});
                const before=await live();
                a.deepEqual([before.pid,before.rendererPid],[owners.main,owners.renderer]);
                nativeFamilyDiagnostic=await require('./native-family-timing.cjs').runNativeFamily(hooks,{roleSmoke});
                const after=await live();
                a.deepEqual(after,before,'timed workload package or runtime identity changed');
                timedAdmission={before,after};
            } else if(pairedArm) {
                const {settledExportOwners}=require('./export-fd-ownership.cjs');
                hooks.ownerEvidence=(expected)=>settledExportOwners(work,liveIdentity,expected);
                pairedRecovery=await require('./paired-live.cjs').runArm(pairedArm,hooks);
            }
            else settledRecovery=await runSettledRecovery(hooks);
        }
        let exportFailureEvidence=null, exportRecoveryMemory=null, helperMemory=null, treeComparison=null;
        if(exportFailure) {
            const {startExportRecoveryMemory}=require('./export-recovery-memory.cjs');
            const monitor=startExportRecoveryMemory([identity.mainPid,identity.rendererPid],()=>app.evaluate(
                ({BrowserWindow})=>[process.pid,BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId()]));
            const {observeHelpers}=require('./helper-probe.cjs');
            const owners={main:identity.mainPid,renderer:identity.rendererPid};
            const snapshot=()=>app.evaluate(({app})=>app.getAppMetrics()
                .map(({pid,type,creationTime})=>({pid,type,creationTime})));
            const {describeTreeComparison}=require('./os-census.cjs');
            const helpers=[], comparisons=[];
            a.ok(fs.existsSync('/proc/'+owners.main+'/task/'+owners.main+'/children'),
                'Hosted runner lacks the scoped process children interface');
            const checkpoint=async stage=>{
                await monitor.checkpoint(stage);
                let result;
                try {
                    comparisons.push({stage,...await describeTreeComparison(owners.main,async()=>{
                        result=await observeHelpers(snapshot,owners);
                        return result.sampled;
                    })});
                }
                catch(error) {throw Error('helper observation at '+stage+': '+error.message,{cause:error});}
                helpers.push({stage,...result});
            };
            exportFailureEvidence=await require('./export-failure.cjs').checkExportFailure(
                page,expect,identity,work,env,checkpoint);
            exportRecoveryMemory=monitor.finish();
            a.deepEqual(helpers.map(r=>r.stage),exportRecoveryMemory.rows.map(r=>r.stage));
            a.ok(helpers.some(r=>r.sampled.some(s=>!s.primary)),'No app-reported helper observed');
            treeComparison=comparisons;
            helperMemory={scope:'electron-reported-app-processes',rows:helpers,
                allDescendantsVerified:false,reviewedLimitsApplied:false,fullMemoryQualification:false};
        }
        let repeated=null,reopenEvidence=null;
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
        let consoleDiagnostic=null;
        if(consoleArm){
            const asar=require(path.join(root,'node_modules/@electron/asar'));
            const builtExeHash=digest(path.join(root,'release/linux-unpacked/diagnostic-hub'),1024**3);
            const attest=()=>attestLive({app,image,work,expected,builtExeHash,asar,root});
            mark('packaged-attestation');
            const before=await attest();
            consoleDiagnostic=await require('./console-cancel-arm.cjs').runArm({page,expect,identity,work,env,root,arm:consoleArm,mark});
            a.deepEqual(await attest(),before);
        }
        mark('main-close');
        await app.close();
        a.deepEqual(await exit,[0,null]);
        for(let i=0;i<50&&fsType(mount);i++) await new Promise(r=>setTimeout(r,50));
        a.equal(fsType(mount),'');
        a.equal(digest(image),expected);
        mark('gui-receipt');
        console.log(JSON.stringify({kind:'same-job-appimage-gui',artifactSHA256:expected,asarSHA256:ASAR,
            filesystem:mountType,normalExit:true,chromiumSandboxEnabled:true,mountReleased:true,
            releaseAcceptance:false,fullMemoryQualification:false,consoleDiagnostic,memoryPilot:pilot,captureExportPilot:capture,repeatedExportPilot:repeated,reopenEvidence,exportFailureEvidence,exportRecoveryMemory,helperMemory,treeComparison,settledRecovery,pairedRecovery,nativeFamilyDiagnostic,timedAdmission}));
    } finally { if(child.exitCode===null && child.signalCode===null) await app.close(); }
}

module.exports={digest,admit,ASAR};
if(require.main===module) main(process.argv.slice(2)).catch(e=>{
    if(process.argv.slice(2).some(x=>x==='--console-control'||x==='--console-cancel'))
        require('./console-cancel-phase.cjs').failureLine(fs.writeSync,e);
    else console.error('same-job GUI check rejected:',e.message);
    process.exitCode=1;
});
