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
    const en={PATH:process.env.PATH,LANG:'C.UTF-8',HOME:path.join(root,'home'),TMPDIR:root,
        DISPLAY:process.env.DISPLAY,XAUTHORITY:process.env.XAUTHORITY,
        HUB_ROUNDTRIP_ROOT:root,HUB_TEST_WORK:root,GTK_USE_PORTAL:'0',XDG_SESSION_TYPE:'x11',
        XDG_RUNTIME_DIR:path.join(root,'runtime'),DBUS_SESSION_BUS_ADDRESS:'unix:path='+path.join(root,'no-session-bus')};
    const app=await _electron.launch({executablePath:image,chromiumSandbox:true,env:en,timeout:24000,
        args:['--ozone-platform=x11','--user-data-dir='+profile]});
    const pid=app.process().pid;
    const stop=app.process().exitCode===null?once(app.process(),'exit'):Promise.resolve([app.process().exitCode,app.process().signalCode]);
    let mount, heldDriverInstalled=false;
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
        assert.equal(fs.existsSync(cancelledDest),false);
        await expect(cancel).toBeVisible({timeout:4000});
        await expect(cancel).toBeEnabled({timeout:4000});
        await cancel.click({timeout:4000});
        await expect(cancel).toBeDisabled({timeout:4000});
        await expect(button).toBeDisabled({timeout:4000});
        assert.equal(fs.existsSync(staged.file),true);
        assert.equal(fs.existsSync(cancelledDest),false);
        await app.evaluate(()=>globalThis.__hubHeldWriteDriver.release());
        await expect(panel.getByText('Export cancelled.',{exact:true})).toBeVisible({timeout:8500});
        await expect(button).toBeEnabled({timeout:3500});
        assert.deepEqual(identity(app.process(),root),pinned);
        assert.deepEqual(fs.readdirSync(cancelledDir),[]);
        assert.equal(countDestinationDescriptors(pid,root,cancelledDir),0);
        assert.equal(sha(fs.readFileSync(journal)),expectedPayload.journalSHA256);
        console.log('native-save: held native write cancellation acknowledged with no output');
        await app.evaluate(()=>{globalThis.__hubHeldWriteDriver.restore();delete globalThis.__hubHeldWriteDriver;});
        heldDriverInstalled=false;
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
        console.log('native-save: retry payload digest and frame count matched pre-fault baseline');
    } finally {
        try { if(heldDriverInstalled) await app.evaluate(()=>{globalThis.__hubHeldWriteDriver.restore();delete globalThis.__hubHeldWriteDriver;}); }
        finally { await app.close(); }
    }
    const [exit,signal]=await stop;
    assert.equal(exit,0); assert.equal(signal,null);
    assert.equal(fs.existsSync(mount),false);
    assert.equal(sha(fs.readFileSync(image)),exact);
    console.log('Native staged-write cancellation and retry verified with a test-only hold; not a formal memory soak.');
}
prove().catch(e=>{console.error(String(e).slice(0,700));process.exitCode=1});
