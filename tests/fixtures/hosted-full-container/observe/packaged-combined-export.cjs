'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {once}=require('node:events');
const {createRequire}=require('node:module');
const {execFile,spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {identity}=require('./soft-export-budget.cjs');
const invoke=require('node:util').promisify(execFile);
const {verifyReadback}=require('./retained-readback.cjs');
const {baseline}=require('./payload-baseline.cjs');
const {countDestinationDescriptors}=require('./export-stage-joined.cjs');
const {prepareDestinations}=require('./fault-destination-admission.cjs');
const {performance}=require('node:perf_hooks');
const {randomUUID}=require('node:crypto');
const [image,source,root,profile]=process.argv.slice(2);
const load=createRequire(path.join(source,'package.json'));
const {_electron,expect}=load('@playwright/test');
const sha=input=>createHash('sha256').update(input).digest('hex');
const exact='09f12f192315de93b99a63b23b25bea1240866644f1f5d6dedd5658cfd274732';
const asar='cd959117eccac2a5a792f78d971c7b34a9a6622c950a2728e1c431a0ad1a178b';
async function prove(){
    assert.notEqual(process.getuid(),0);
    assert.equal(path.dirname(profile),root);
    assert.equal(sha(fs.readFileSync(image)),exact);
    const seed=JSON.parse(fs.readFileSync(path.join(root,'seed.json'),'utf8'));
    assert.match(seed.captureId,/^[a-f0-9-]{36}$/);
    assert.equal(seed.nativeCaptureReopened,true);
    const journal=path.join(profile,'captures-v1',seed.captureId,'raw.jsonl');
    const expectedPayload=baseline(fs.readFileSync(journal));
    assert.equal(expectedPayload.journalSHA256,seed.rawSHA256);
    assert.equal(expectedPayload.bytes,seed.sourceBytes);
    for(const p of ['home','retry','runtime']) fs.mkdirSync(path.join(root,p),{mode:0o700});
    const capped=path.join(root,'exports');
    assert.equal(fs.realpathSync(capped),capped);
    assert.equal(fs.statSync(capped).uid,process.getuid());
    assert.equal(fs.statSync(capped).mode&0o777,0o700);
    assert.notEqual(fs.statSync(capped).dev,fs.statSync(root).dev);
    const capacity=fs.statfsSync(capped);
    assert.equal(capacity.bsize*capacity.blocks,96*1024);
    assert.deepEqual(fs.readdirSync(capped),[]);
    assert(seed.sourceBytes>96*1024);
    const destinations={privateRoot:root,fault:capped,retry:path.join(root,'retry'),outputBytes:seed.sourceBytes};
    const pinnedDestinations=prepareDestinations(destinations);
    console.log('native-save: isolated export destination capacity admitted');
    const en={PATH:process.env.PATH,LANG:'C.UTF-8',HOME:path.join(root,'home'),TMPDIR:root,
        DISPLAY:process.env.DISPLAY,XAUTHORITY:process.env.XAUTHORITY,
        HUB_ROUNDTRIP_ROOT:root,HUB_TEST_WORK:root,GTK_USE_PORTAL:'0',XDG_SESSION_TYPE:'x11',
        XDG_RUNTIME_DIR:path.join(root,'runtime'),DBUS_SESSION_BUS_ADDRESS:'unix:path='+path.join(root,'no-session-bus')};
    const app=await _electron.launch({executablePath:image,chromiumSandbox:true,env:en,timeout:24000,
        args:['--ozone-platform=x11','--user-data-dir='+profile]});
    const pid=app.process().pid;
    const stop=app.process().exitCode===null?once(app.process(),'exit'):Promise.resolve([app.process().exitCode,app.process().signalCode]);
    let mount, heldDriverInstalled=false;
    const cycleNonce=randomUUID(), timeline=[];
    const mark=(event)=>timeline.push({event,monotonicMs:performance.now()});
    let admittedAppHash, outputSHA256, outputBytes;
    try {
        const nav=await app.firstWindow({timeout:14000});
        const exe=fs.readlinkSync('/proc/'+pid+'/exe');
        mount=path.dirname(exe);
        assert.equal(path.basename(exe),'diagnostic-hub');
        assert.equal(path.dirname(mount),root);
        assert.ok(path.basename(mount).startsWith('.mount_'));
        const mountInfo=async()=>await invoke('/usr/bin/findmnt',['--mountpoint',mount,'-nro','FSTYPE'],{timeout:2000});
        const kind=(await mountInfo()).stdout.trim();
        assert.ok(kind==='fuse'||kind==='fuse.'+path.basename(image),'unexpected FUSE runtime type');
        assert.equal(sha(fs.readFileSync(path.join(mount,'resources','app.asar'))),asar);
        console.log('native-save: mounted package and bundle admitted');
        await nav.getByRole('button',{name:'Automation',exact:true}).click({timeout:8000});
        const flow=nav.getByRole('region',{name:'Automation',exact:true});
        await flow.getByLabel('Automation transport',{exact:true}).selectOption('serial',{timeout:6000});
        const panel=flow.getByLabel('Stored Serial captures',{exact:true});
        const row=panel.locator('[data-capture-id="'+seed.captureId+'"]');
        await expect(row).toHaveCount(1,{timeout:9000});
        await row.getByRole('checkbox').check({timeout:4000});
        await panel.getByLabel('Export scope',{exact:true}).selectOption('selected',{timeout:4000});
        await panel.getByLabel('Export format',{exact:true}).selectOption('json',{timeout:4000});
        console.log('native-save: exact capture selected');
        const health={mainNavigation:0,rendererCrash:0,pageClose:0};
        nav.on('framenavigated',frame=>{if(frame===nav.mainFrame())health.mainNavigation++;});
        nav.on('crash',()=>{health.rendererCrash++;});
        nav.on('close',()=>{health.pageClose++;});
        const appIdentity=identity(app.process(),root);
        admittedAppHash=sha(JSON.stringify(appIdentity));
        mark('cancel-start');
        {
        const cancelledDir=path.join(root,'retry');
        const cancelledDest=path.join(cancelledDir,'cancelled.json');
        const button=panel.getByRole('button',{name:'Download QA results',exact:true});
        const cancel=panel.getByRole('button',{name:'Cancel export',exact:true});
        const helper=path.join(__dirname,'owned-save-dialog.py');
        const pinned=identity(app.process(),root);
        assert.deepEqual(fs.readdirSync(cancelledDir),[]);
        await app.evaluate((_electron,{driverFile,dir})=>{
            const loader=process.getBuiltinModule('module').createRequire(process.execPath);
            if(!process.versions.electron || globalThis.__hubHeldWriteDriver) throw Error('Unexpected test ownership');
            globalThis.__hubHeldWriteDriver=loader(driverFile)(loader('original-fs').promises,dir);
        },{driverFile:path.join(__dirname,'held-export-write-driver.cjs'),dir:cancelledDir});
        heldDriverInstalled=true;
        await button.click({timeout:4000});
        await invoke('/usr/bin/python3',['-EsB',helper,String(pid),cancelledDest,'save'],{env:en,timeout:9500});
        await expect.poll(async()=>Boolean(await app.evaluate(()=>globalThis.__hubHeldWriteDriver.observed)),{timeout:8000}).toBe(true);
        const staged=await app.evaluate(()=>globalThis.__hubHeldWriteDriver.observed);
        assert.equal(path.dirname(staged.file),cancelledDir);
        assert.equal(fs.readlinkSync('/proc/'+pid+'/fd/'+staged.fd),staged.file);
        assert.equal(fs.statSync(staged.file).size,staged.bytes);
        mark('cancel-stage-fd-verified');
        assert.equal(fs.existsSync(cancelledDest),false);
        await expect(cancel).toBeVisible({timeout:4000});
        await expect(cancel).toBeEnabled({timeout:4000});
        await cancel.click({timeout:4000});
        await expect(cancel).toBeDisabled({timeout:4000});
        mark('cancel-request-acknowledged');
        await expect(button).toBeDisabled({timeout:4000});
        assert.equal(fs.existsSync(staged.file),true);
        assert.equal(fs.existsSync(cancelledDest),false);
        await app.evaluate(()=>globalThis.__hubHeldWriteDriver.release());
        mark('cancel-held-write-released');
        await expect(panel.getByText('Export cancelled.',{exact:true})).toBeVisible({timeout:8500});
        await expect(button).toBeEnabled({timeout:3500});
        assert.deepEqual(identity(app.process(),root),pinned);
        assert.deepEqual(fs.readdirSync(cancelledDir),[]);
        assert.equal(countDestinationDescriptors(pid,root,cancelledDir),0);
        assert.equal(sha(fs.readFileSync(journal)),expectedPayload.journalSHA256);
        console.log('native-save: held native write cancellation acknowledged with no output');
        mark('cancel-retired');
        await app.evaluate(()=>{globalThis.__hubHeldWriteDriver.restore();delete globalThis.__hubHeldWriteDriver;});
        heldDriverInstalled=false;
        mark('cancel-retry-start');
        const retryDest=path.join(root,'retry','capture-1.json');
        await button.click({timeout:4000});
        console.log('native-save: retry destination rebound before activation');
        await invoke('/usr/bin/python3',['-EsB',path.join(__dirname,'owned-save-dialog.py'),String(pid),retryDest,'save'],{env:en,timeout:9500});
        console.log('native-save: owned dialog accepted input');
        await expect(panel.getByText('Export saved.',{exact:true})).toBeVisible({timeout:8500});
        assert.deepEqual(fs.readdirSync(path.dirname(retryDest)),['capture-1.json']);
        const info=fs.lstatSync(retryDest);
        assert.ok(info.isFile()&&info.nlink===1&&info.size<8*1024*1024);
        const retryJournal=fs.readFileSync(journal);
        assert.equal(sha(retryJournal),expectedPayload.journalSHA256);
        const readback=verifyReadback(JSON.parse(fs.readFileSync(retryDest,'utf8')),retryJournal,seed.captureId);
        assert.deepEqual(identity(app.process(),root),pinned);
        assert.equal(health.mainNavigation+health.rendererCrash+health.pageClose,0);
        assert.deepEqual(readback,{
            bytes:expectedPayload.bytes,frames:expectedPayload.frames,
            payloadSHA256:expectedPayload.payloadSHA256
        });
        const firstOutputSHA=sha(fs.readFileSync(retryDest));
        outputSHA256=firstOutputSHA;
        outputBytes=info.size;
        assert.equal(countDestinationDescriptors(pid,root,cancelledDir),0);
        fs.unlinkSync(retryDest);
        assert.deepEqual(fs.readdirSync(cancelledDir),[]);
        console.log('combined-export: cancel cleanup and retry finished before kernel fault');
        mark('cancel-retry-retired');
        const stageIDs=new Set();
        for(const ordinal of [1]){
            const filename='capture-'+ordinal+'.json';
            const dest=path.join(root,'exports',filename);
            const button=panel.getByRole('button',{name:'Download QA results',exact:true});
            const witness=spawn('/usr/bin/python3',['-EsB',path.join(__dirname,'stage-sidecar.py'),path.dirname(dest)],{
                env:en,stdio:['pipe','pipe','inherit']
            });
            const witnessDone=once(witness,'exit');
            const lines=createInterface({input:witness.stdout})[Symbol.asyncIterator]();
            try {
                assert.equal((await lines.next()).value,'ready');
                const pinned=identity(app.process(),root);
                mark('disk-full-start');
                assert.equal(countDestinationDescriptors(pid,root,capped),0);
                let faultVerdict=null, stageVerdict=null;
                let chooser=null;
                const retained=panel.getByText('Export did not complete; stored captures are retained.',{exact:true});
                const blocked=panel.getByText('Export cleanup is not acknowledged; results operations remain blocked.',{exact:true});
                const saved=panel.getByText('Export saved.',{exact:true});
                const cancelled=panel.getByText('Export cancelled.',{exact:true});
                const exporting=panel.getByText('Exporting complete stored captures…',{exact:true});
                try {
                    await button.click({timeout:4000});
                    await expect(exporting).toBeVisible({timeout:4500});
                    await expect(retained).toBeHidden({timeout:4500});
                    await expect(saved).toBeHidden({timeout:4500});
                    const helper=path.join(__dirname,'owned-save-dialog.py');
                    const prepared=(await invoke('/usr/bin/python3',['-EsB',helper,String(pid),dest,'prepare'],{env:en,timeout:9500})).stdout.trim();
                    assert.match(prepared,/^0x[0-9a-f]{1,12}$/);
                    prepareDestinations(destinations,pinnedDestinations);
                    console.log('native-save: fault mount rebound before activation');
                    chooser=JSON.parse((await invoke('/usr/bin/python3',['-EsB',helper,String(pid),dest,'activate',prepared],{env:en,timeout:14000})).stdout);
                    assert(chooser.inputSent===true && typeof chooser.chooserVisible==='boolean');
                    assert(Number.isInteger(chooser.newOwnedWindows) && chooser.newOwnedWindows>=0 && chooser.newOwnedWindows<=8);
                    await expect(retained).toBeVisible({timeout:8500});
                    await expect(button).toBeEnabled({timeout:3500});
                } catch (error) {faultVerdict=error;}
                const child=app.process();
                const closed=nav.isClosed();
                const status=closed?'page-closed':(await Promise.all([retained,blocked,saved,cancelled,exporting].map(
                    async (locator)=>await locator.isVisible().catch(()=>false)))).map(Number).join('');
                const healthReceipt={...health,
                    resultPanel:closed?false:await panel.isVisible().catch(()=>false),
                    resultsButton:closed?false:await button.isVisible().catch(()=>false),
                    exactRow:closed?false:await row.isVisible().catch(()=>false),
                    alertVisible:closed?false:await panel.getByRole('alert').first().isVisible().catch(()=>false),
                    statusVisible:closed?false:await panel.getByRole('status').first().isVisible().catch(()=>false)
                };
                const hasFinal=fs.existsSync(dest);
                try {
                    witness.stdin.end('verify\n');
                    const receipt=JSON.parse((await lines.next()).value);
                    assert(receipt.created&&receipt.opened&&receipt.closed&&receipt.removed);
                    assert.equal(typeof receipt.stage,'string');
                    assert.equal(stageIDs.has(receipt.stage),false);
                    stageIDs.add(receipt.stage);
                    assert.deepEqual(await witnessDone,[0,null]);
                    stageVerdict=true;
                } catch {stageVerdict=false;}
                console.log('native-fault-receipt '+JSON.stringify({
                    healthReceipt,chooser,exit:child.exitCode,signal:child.signalCode,status,
                    order:'retained/blocked/saved/cancelled/exporting',hasFinal,stageVerdict,
                    journalMatch:sha(fs.readFileSync(journal))===seed.rawSHA256
                }));
                if(faultVerdict)throw faultVerdict;
                assert(stageVerdict,'staged-failure observation missing');
                assert.equal(health.rendererCrash,0);
                assert.equal(health.mainNavigation,0);
                assert.deepEqual(identity(child,root),pinned);
                assert.deepEqual(fs.readdirSync(path.dirname(dest)),[]);
                assert.equal(countDestinationDescriptors(pid,root,capped),0,
                    'failed export still owns an output descriptor');
                assert.deepEqual(identity(child,root),pinned);
                assert.equal(sha(fs.readFileSync(journal)),seed.rawSHA256);
                console.log('native-save: failed attempt staged and retired with no output');
                mark('disk-full-retired');
            } finally {
                if(witness.exitCode===null&&witness.signalCode===null)witness.kill();
            }
            const retryDir=path.join(root,'retry');
            const retryDest=path.join(retryDir,filename);
            const helper=path.join(__dirname,'owned-save-dialog.py');
            const processBeforeRetry=identity(app.process(),root);
            mark('disk-full-retry-start');
            await button.click({timeout:4000});
            await expect(panel.getByText('Exporting complete stored captures…',{exact:true})).toBeVisible({timeout:4500});
            const retryWindow=(await invoke('/usr/bin/python3',['-EsB',helper,String(pid),retryDest,'prepare'],{env:en,timeout:9500})).stdout.trim();
            assert.match(retryWindow,/^0x[0-9a-f]{1,12}$/);
            prepareDestinations(destinations,pinnedDestinations);
            console.log('native-save: retry destination rebound before activation');
            const activated=JSON.parse((await invoke('/usr/bin/python3',['-EsB',helper,String(pid),retryDest,'activate',retryWindow],{env:en,timeout:14000})).stdout);
            assert.equal(activated.inputSent,true);
            console.log('native-save: owned dialog accepted input');
            await expect(panel.getByText('Export saved.',{exact:true})).toBeVisible({timeout:8500});
            assert.deepEqual(fs.readdirSync(retryDir),[filename]);
            const info=fs.lstatSync(retryDest);
            assert.ok(info.isFile()&&info.nlink===1&&info.size<8*1024*1024);
            const retryJournal=fs.readFileSync(journal);
            assert.equal(sha(retryJournal),expectedPayload.journalSHA256);
            const readback=verifyReadback(JSON.parse(fs.readFileSync(retryDest,'utf8')),retryJournal,seed.captureId);
            assert.deepEqual(readback,{
                bytes:expectedPayload.bytes,frames:expectedPayload.frames,
                payloadSHA256:expectedPayload.payloadSHA256
            });
            console.log('native-save: retry payload digest and frame count matched pre-fault baseline');
            assert.deepEqual(identity(app.process(),root),processBeforeRetry);
            assert.deepEqual(identity(app.process(),root),appIdentity);
            assert.equal(health.rendererCrash+health.mainNavigation+health.pageClose,0);
            assert.equal(countDestinationDescriptors(pid,root,retryDir),0);
            assert.equal(sha(fs.readFileSync(retryDest)),firstOutputSHA);
            console.log('combined-export: both independently saved retries have identical JSON bytes');
            fs.unlinkSync(retryDest);
            assert.deepEqual(fs.readdirSync(retryDir),[]);
            console.log('native-save: completed same-process cycle '+ordinal);
            mark('disk-full-retry-retired');

        }
        }
    } finally {
        try { if(heldDriverInstalled) await app.evaluate(()=>{globalThis.__hubHeldWriteDriver.restore();delete globalThis.__hubHeldWriteDriver;}); }
        finally { await app.close(); }
    }
    const [exit,signal]=await stop;
    assert.equal(exit,0); assert.equal(signal,null);
    assert.equal(fs.existsSync(mount),false);
    assert.equal(sha(fs.readFileSync(image)),exact);
    console.log('Native write-failure recovery, exact saved bytes and clean mount retirement verified.');
    assert.deepEqual(timeline.map(m=>m.event),['cancel-start', 'cancel-stage-fd-verified', 'cancel-request-acknowledged', 'cancel-held-write-released', 'cancel-retired', 'cancel-retry-start', 'cancel-retry-retired', 'disk-full-start', 'disk-full-retired', 'disk-full-retry-start', 'disk-full-retry-retired']);
    assert(timeline.every((m,i)=>!i||m.monotonicMs>timeline[i-1].monotonicMs));
    console.log('native-export-diagnostic-cycle '+JSON.stringify({cycleNonce, exact, asar, admittedAppHash, captureId:seed.captureId, journalSHA256:seed.rawSHA256, outputSHA256, outputBytes, timeline, aggregateQualified:false}));
}
prove().catch(e=>{console.error(String(e).slice(0,700));process.exitCode=1});
