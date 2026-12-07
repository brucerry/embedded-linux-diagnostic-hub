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

function admit(identity, image, mount, work, mountType, asar, expectedAsar=ASAR) {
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
    a.match(expectedAsar,/^[a-f0-9]{64}$/);
    a.equal(asar,expectedAsar);
}

function fsType(mount) {
    try { return execFileSync('/usr/bin/findmnt',['--mountpoint',mount,'-nro','FSTYPE'],{encoding:'utf8',timeout:2000}).trim(); }
    catch (e) { if(e.status === 1 && !e.signal && !e.stdout) return ''; throw e; }
}

async function main(args) {
    const option=args[4];
    const reopening=['--reopen-normal','--reopen-forced'].includes(option);
    const quitMode=/^--results-quit-(save|cancel)$/.exec(option)?.[1];
    const failureMode=/^--results-enospc-(plain|cancel)$/.exec(option)?.[1];
    const resultsTimed=option==='--results-memory-normal-timed'?'normal':option==='--results-memory-mixed-timed'?'mixed':false;
    const firstSlot=option==='--results-memory-first-slot';
    const fullMatch=/^--results-memory-full-(normal|forced)(-probe)?$/.exec(option);
    const fullMode=fullMatch?.[1]??null;
    const fullProbe=Boolean(fullMatch?.[2]);
    const resultsSeries=option==='--results-memory-repeat'||resultsTimed||firstSlot||fullMode;
    const resultsCancel=option==='--results-cancel'||Boolean(quitMode)||Boolean(failureMode);
    a.ok(args.length===4 || (args.length===5 && ['--results-memory-full-normal','--results-memory-full-forced','--results-memory-full-normal-probe','--results-memory-full-forced-probe','--results-memory-first-slot','--results-memory-mixed-timed','--results-memory-normal-timed','--results-memory-repeat','--results-cancel','--results-enospc-plain','--results-enospc-cancel','--results-quit-save','--results-quit-cancel','--memory-pilot','--capture-export-pilot','--export-failure','--export-family','--ssh-rearm','--ssh-rearm-repeat','--ssh-rearm-timed','--ssh-link-timed','--ssh-persistent-capture','--ssh-persistent-timed-control','--ssh-persistent-timed-details','--ssh-persistent-cleanup-ui','--ssh-persistent-cleanup-storage','--ssh-persistent-readback-ipc','--ssh-persistent-readback-external','--ssh-persistent-preview-match','--ssh-persistent-preview-exclude','--ssh-persistent-heap-quiet','--ssh-persistent-heap-sparse','--ssh-persistent-setup-rebuild','--ssh-persistent-setup-reuse','--ssh-persistent-setup-visit','--ssh-persistent-idle-visit','--ssh-persistent-idle-review','--ssh-persistent-heading-scroll-on','--ssh-persistent-heading-scroll-off','--ssh-persistent-viewer-live','--ssh-persistent-viewer-export','--repeat-normal','--repeat-forced'].includes(option))
        || (args.length===6 && reopening));
    const sshRearm=option==='--ssh-rearm';
    const repeatedSsh=option==='--ssh-rearm-repeat';
    const timedSsh=option==='--ssh-rearm-timed'||option==='--ssh-link-timed'||['--ssh-persistent-capture','--ssh-persistent-timed-control','--ssh-persistent-timed-details','--ssh-persistent-cleanup-ui','--ssh-persistent-cleanup-storage','--ssh-persistent-readback-ipc','--ssh-persistent-readback-external','--ssh-persistent-preview-match','--ssh-persistent-preview-exclude','--ssh-persistent-heap-quiet','--ssh-persistent-heap-sparse','--ssh-persistent-setup-rebuild','--ssh-persistent-setup-reuse','--ssh-persistent-setup-visit','--ssh-persistent-idle-visit','--ssh-persistent-idle-review','--ssh-persistent-heading-scroll-on','--ssh-persistent-heading-scroll-off','--ssh-persistent-viewer-live','--ssh-persistent-viewer-export'].includes(option);
    const checkedAsar=(resultsSeries||resultsCancel||sshRearm||repeatedSsh||timedSsh)?(process.env.HUB_REARM_PATCHED_ASAR??ASAR):ASAR;
    const repeatMarker=()=>{
        const f=process.env.HUB_REARM_STAGE_PATH;
        a.ok(f&&path.isAbsolute(f)&&path.basename(f)==='stages.txt');
        const parent=path.dirname(f);
        a.equal(fs.realpathSync(parent),parent);
        const st=fs.lstatSync(parent);
        a.ok(st.isDirectory()&&st.uid===process.getuid()&&(st.mode&0o077)===0);
        fs.closeSync(fs.openSync(f,'wx',0o600));
        return phase=>{
            a.match(phase,/^[a-z0-9-]{3,44}$/);
            a.ok(fs.lstatSync(f).size<4096);
            fs.appendFileSync(f,phase+'\n',{encoding:'utf8',flag:'a'});
        };
    };
    const mark=resultsSeries?repeatMarker():resultsCancel?require('./results-cancel-stage.cjs').marker(process.env.HUB_REARM_STAGE_PATH,quitMode,failureMode):
        require('./rearm-stage.cjs').marker(sshRearm?process.env.HUB_REARM_STAGE_PATH:null);
    mark('driver');
    const memoryPilot=option==='--memory-pilot', capturePilot=option==='--capture-export-pilot';
    const exportFailure=option==='--export-failure', exportFamily=option==='--export-family';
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
    if(fullMode)fs.mkdirSync(profile,{mode:0o700});
    if(/^--ssh-persistent-(?:readback|preview|heap|setup|idle|heading|viewer)-/.test(option??''))fs.mkdirSync(profile,{mode:0o700});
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
    if(capturePilot||mode||exportFailure||exportFamily||resultsCancel||resultsSeries){
        Object.assign(env,{XDG_SESSION_TYPE:'x11',GTK_USE_PORTAL:'0',
            DBUS_SESSION_BUS_ADDRESS:'unix:path='+path.join(env.XDG_RUNTIME_DIR,'absent-bus'),HUB_TEST_WORK:work});
        execFileSync('/usr/bin/python3',['-IB',path.join(__dirname,'display-guard.py'),'--check-only'],{env,timeout:5000});
        process.chdir(work);
        appArgs.push('--ozone-platform=x11','--xdg-portal-required-version=999');
    }

    if(mode==='forced'||fullMode==='forced') appArgs.push('--js-flags=--expose-gc');
    mark('before-launch');
    const app = await _electron.launch({executablePath:image,args:appArgs,
        env,chromiumSandbox:true,timeout:30000});
    mark('electron-launched');
    const child = app.process();
    const exit = child.exitCode===null && child.signalCode===null ? once(child,'exit') : Promise.resolve([child.exitCode,child.signalCode]);
    try {
        const page=await app.firstWindow();
        await expect(page.getByRole('heading',{name:'Device overview'})).toBeVisible({timeout:10000});
        mark('app-window');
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
        admit(identity,image,mount,work,mountType,digest(path.join(mount,'resources/app.asar')),checkedAsar);
        const lifetime=fullMode?require('./linux-save-lifetime.cjs').observe({
            image,imageHash:expected,asar:checkedAsar,mount,profile,main:identity.mainPid,
            renderer:identity.rendererPid,digest}):null;
        mark('package-admitted');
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
        let resultsMemory;
        if(process.env.HUB_RESULTS_MEMORY_PREFLIGHT==='1'){
            a.ok(resultsCancel&&!quitMode&&(failureMode===undefined||failureMode==='plain'));
            a.equal(await page.evaluate(()=>typeof globalThis.gc),'undefined');
            resultsMemory=require('./results-memory-preflight.cjs').startResultsMemory({
                snapshot:()=>app.evaluate(({app})=>app.getAppMetrics()
                    .map(({pid,type,creationTime})=>({pid,type,creationTime}))),
                owners:{main:identity.mainPid,renderer:identity.rendererPid},
            });
        }
        const cancelEvidence=resultsCancel?await require('./results-export-cancel-pilot.cjs').runResultsCancel({
            app,page,expect,identity,work,env,stage:mark,quitMode,failureMode,exit,memory:resultsMemory,
        }):null;
        let resultsSeriesEvidence=null;
        if(resultsSeries){
            const protocol=fullMode==='forced'?await page.context().newCDPSession(page):null;
            try {
                resultsSeriesEvidence=await require('./repeated-stored-results-memory.cjs')
                    .runRepeatedResults({app,page,expect,identity,work,env,stage:mark,exit,
                        timed:resultsTimed,firstSlot,fullMode,fullProbe,forceGc:protocol?async()=>{
                            await app.evaluate(()=>globalThis.gc());
                            await protocol.send('HeapProfiler.collectGarbage');
                        }:null});
            } finally {if(protocol)await protocol.detach();}
        }
        const family=exportFamily?await require('./export-family.cjs').run(app,page,expect,identity,work,env):null;
        let rearm=null;
        if(sshRearm){
            const peerEntry=path.join(path.dirname(work),'peer','owned-rearm.ts');
            const {openOwnedRearmPeer}=require(peerEntry);
            const {procSample}=require('./memory-pilot.cjs');
            const peer=await openOwnedRearmPeer(), samples=[];
            mark('peer-open');
            try{
                rearm=await require('./rearm-ui.cjs').attemptRearm({
                    app,page,expect,peer,procSample,identity,mark,
                    diagnose:(label,peerPhase)=>{
                        a.match(label,/^(?:capture|old|new)-[a-z-]{1,60}$/);
                        if(peerPhase!==undefined)a.match(peerPhase,/^peer-[a-z-]{1,35}$/);
                        fs.writeFileSync(path.join(path.dirname(work),'capture-status.txt'),[label,peerPhase].filter(Boolean).join(' ')+'\n',{mode:0o600,flag:'wx'});
                    },
                    checkpoint:async stage=>{
                        mark(stage);
                        const rss=[identity.mainPid,identity.rendererPid].map(pid=>procSample(pid).rssBytes);
                        a.ok(rss.every(Number.isSafeInteger)); samples.push({stage,rss});
                    }
                });
            }finally{await peer.close();}
            mark('peer-closed');
            rearm={...rearm,samples,peerListenerClosed:true,reviewedLimitsApplied:false};
        }
        let timedSshEvidence=null;
        if(timedSsh){
            const {openOwnedRearmPeer}=require(path.join(path.dirname(work),'peer','owned-rearm.ts'));
            const stageFile=path.join(path.dirname(work),'repeat-stage.txt');
            const stage=label=>{a.match(label,/^[a-z-]{2,40}$/);fs.appendFileSync(stageFile,label+'\n',{mode:0o600});};
            stage('admitted');
            timedSshEvidence=await require('./long-native-ssh.cjs').runLongNative({
                app,page,expect,identity,openPeer:openOwnedRearmPeer,stage,profile,work,
                workload:option?.startsWith('--ssh-persistent-')?option.slice(6):option==='--ssh-link-timed'?'link-only':'capture',
            });
            stage('pilot-complete');
        }
        let repeatedSshEvidence=null;
        if(repeatedSsh){
            const peerEntry=path.join(path.dirname(work),'peer','owned-rearm.ts');
            const {openOwnedRearmPeer}=require(peerEntry);
            const {procSample}=require('./memory-pilot.cjs');
            const {observeHelpers}=require('./helper-probe.cjs');
            const {repeatCapture}=require('./repeat-ssh-capture.cjs');
            const {attemptRearm}=require('./rearm-ui.cjs');
            const snapshot=()=>app.evaluate(({app})=>app.getAppMetrics().map(({pid,type,creationTime})=>({pid,type,creationTime})));
            a.equal(await page.evaluate(()=>typeof globalThis.gc),'undefined');
            const stageFile=path.join(path.dirname(work),'repeat-stage.txt');
            const stage=label=>{a.match(label,/^[a-z-]{2,40}$/);fs.appendFileSync(stageFile,label+'\n',{mode:0o600});};
            stage('admitted');
            repeatedSshEvidence=await repeatCapture({page,openPeer:openOwnedRearmPeer,cycles:3,
                replay:(peer,checkpoint)=>attemptRearm({app,page,expect,peer,procSample,identity,mark:stage,
                     checkpoint:async name=>{await checkpoint(name);stage(name);}}),
                observe:async()=>(await observeHelpers(snapshot,{main:identity.mainPid,renderer:identity.rendererPid})).sampled
            });
            stage('pilot-complete');
        }
        let repeated=null,reopenEvidence=null;
        const catalog=()=>page.evaluate(async()=>{
            const l=await window.diagnosticHub.captureStorage({op:'page',limit:50});
            if(!l.ok) throw Error('capture catalog unavailable');
            return l.value.records.map(row=>row.id);
        });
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
        await resultsMemory?.checkpoint('pre-close');
        const resultsMemoryEvidence=resultsMemory?.finish();
        lifetime?.beforeClose();
        mark('before-app-close');
        if(!quitMode)await app.close();
        a.deepEqual(await exit,[0,null]);
        mark('app-closed');
        for(let i=0;i<50&&fsType(mount);i++) await new Promise(r=>setTimeout(r,50));
        a.equal(fsType(mount),'');
        const fullDurationLifetime=await lifetime?.afterClose(fsType)??null;
        mark('mount-released');
        a.equal(digest(image),expected);
        const exportRecoveryJoin=exportFailureEvidence
            ? require('./export-memory-join.cjs').join({
                artifact:expected,asar:ASAR,failure:exportFailureEvidence,
                phases:exportRecoveryMemory,helpers:helperMemory,exit:await exit,
                mountReleased:!fsType(mount),sandbox:identity.rendererSandbox===true&&identity.bypass===false,
            })
            : null;
        console.log(JSON.stringify({kind:'same-job-appimage-gui',artifactSHA256:expected,asarSHA256:checkedAsar,
            filesystem:mountType,normalExit:true,chromiumSandboxEnabled:true,mountReleased:true,
            releaseAcceptance:false,fullMemoryQualification:false,fullDurationLifetime,resultsCancel:cancelEvidence,resultsMemoryEvidence,resultsSeriesEvidence,exportFamily:family,sshRearm:rearm,timedSshEvidence,repeatedSshEvidence,memoryPilot:pilot,captureExportPilot:capture,repeatedExportPilot:repeated,reopenEvidence,exportFailureEvidence,exportRecoveryMemory,helperMemory,exportRecoveryJoin}));
    } finally { if(child.exitCode===null && child.signalCode===null) await app.close(); }
}

module.exports={digest,admit,ASAR};
if(require.main===module) main(process.argv.slice(2)).catch(e=>{
    console.error('same-job GUI check rejected:',e.message);
    process.exitCode=1;
});
