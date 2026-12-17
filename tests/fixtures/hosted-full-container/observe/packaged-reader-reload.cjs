'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {once}=require('node:events');
const {createRequire}=require('node:module');
const {execFile}=require('node:child_process');
const invoke=require('node:util').promisify(execFile);
const {baseline}=require('./payload-baseline.cjs');
const [image,source,root,profile]=process.argv.slice(2);
const load=createRequire(path.join(source,'package.json'));
const {_electron}=load('@playwright/test');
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
    for(const p of ['home','runtime']) fs.mkdirSync(path.join(root,p),{mode:0o700});
    const {verifyStockCaptureReload}=await import('./stock-reader-reload-probe.mjs');
    const en={PATH:process.env.PATH,LANG:'C.UTF-8',HOME:path.join(root,'home'),TMPDIR:root,
        DISPLAY:process.env.DISPLAY,XAUTHORITY:process.env.XAUTHORITY,
        HUB_ROUNDTRIP_ROOT:root,HUB_TEST_WORK:root,GTK_USE_PORTAL:'0',XDG_SESSION_TYPE:'x11',
        XDG_RUNTIME_DIR:path.join(root,'runtime'),DBUS_SESSION_BUS_ADDRESS:'unix:path='+path.join(root,'no-session-bus')};
    const app=await _electron.launch({executablePath:image,chromiumSandbox:true,env:en,timeout:24000,
        args:['--ozone-platform=x11','--user-data-dir='+profile]});
    const pid=app.process().pid;
    const stop=app.process().exitCode===null?once(app.process(),'exit'):Promise.resolve([app.process().exitCode,app.process().signalCode]);
    let mount;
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
        let observedReload=0;
        const mainPID=await app.evaluate(()=>process.pid);
        nav.on('framenavigated', frame=>{if(frame===nav.mainFrame()) observedReload++;});
        const result=await verifyStockCaptureReload(nav,seed.captureId);
        assert.equal(observedReload,1);
        assert.equal(await app.evaluate(()=>process.pid),mainPID);
        assert.equal(sha(fs.readFileSync(journal)),expectedPayload.journalSHA256);
        console.log(JSON.stringify({actualAppImageReload:true,exactJournalUnchanged:true,...result,releaseAcceptance:false}));
    } finally {await app.close();}
    const [exit,signal]=await stop;
    assert.equal(exit,0); assert.equal(signal,null);
    assert.equal(fs.existsSync(mount),false);
    assert.equal(sha(fs.readFileSync(image)),exact);
    console.log('Packaged reader reload and app retirement verified; not formal memory qualification.');
}
prove().catch(e=>{console.error(String(e).slice(0,700));process.exitCode=1});
