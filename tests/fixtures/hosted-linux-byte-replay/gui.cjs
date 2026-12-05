'use strict';
const a = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {once} = require('node:events');
const fs = require('node:fs');
const {constants} = fs;
const path = require('node:path');
const {sampleStableMain}=require('./memory-smoke.cjs');
const ASAR = '3101d435dbccf88160b7e3cf154405cc9ccdf5eb08d1ac561644ae88a6dc657d';

function digest(file, max = 200 * 2 ** 20) {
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
    a.ok(mountType === 'fuse' || mountType === `fuse.${path.basename(image)}`,
        'expected FUSE type for the selected AppImage');
    a.equal(asar,ASAR);
}

function fsType(mount) {
    try { return execFileSync('/usr/bin/findmnt',['--mountpoint',mount,'-nro','FSTYPE'],{encoding:'utf8',timeout:2000}).trim(); }
    catch (e) { if(e.status === 1 && !e.signal && !e.stdout) return ''; throw e; }
}

async function attestLive({app,image,work,expected,builtExeHash,asar}) {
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
    for (const [file, expected] of [
        ['dist-electron/main.cjs','249da2082c057141866649ad073e3506dbf66a996579912142c65b58febd7042'],
        ['dist-electron/preload.cjs','38d029db3e6d2a51cc0f30107d34528d2b9ac7105c6758bbf9d8a1536a784b31'],
    ]) {
        a.equal(createHash('sha256').update(asar.extractFile(identity.appPath,file)).digest('hex'),expected);
    }
    a.match(identity.birth,/^[0-9]+$/);
    const witnessed=JSON.parse(execFileSync('/usr/bin/python3',['-IB',path.join(__dirname,'witness.py'),
        String(identity.mainPid),identity.birth,mountedExecutable,builtExeHash],{encoding:'utf8',timeout:10000}));
    a.equal(witnessed.pid,identity.mainPid);
    a.equal(String(witnessed.start_tick),identity.birth);
    a.equal(witnessed.executable_sha256,builtExeHash);
    return Object.freeze({mount,mountType,pid:identity.mainPid,startTick:identity.birth,
        packageSha256:expected,asarSha256:ASAR,executableSha256:builtExeHash});
}

async function main(args) {
    a.equal(args.length,4);
    const [root,image,work]=args.slice(0,3).map(p=>fs.realpathSync(p));
    const expected = args[3];
    a.notEqual(process.getuid(),0);
    a.match(expected,/^[a-f0-9]{64}$/);
    a.equal(digest(image),expected);
    const builtExecutable=path.join(root,'release/linux-unpacked/diagnostic-hub');
    const builtExeHash=digest(builtExecutable,1024 ** 3);
    const asar=require(path.join(root,'node_modules/@electron/asar'));
    a.equal(typeof asar.extractFile,'function');
    const { _electron, expect } = require(path.join(root,'node_modules/@playwright/test'));
    const env = {PATH:'/usr/bin:/bin', LANG:'C.UTF-8', DISPLAY:process.env.DISPLAY,
        XAUTHORITY:process.env.XAUTHORITY, HOME:work, TMPDIR:work, XDG_CONFIG_HOME:path.join(work,'config'),
        XDG_CACHE_HOME:path.join(work,'cache'), XDG_DATA_HOME:path.join(work,'data'),
        XDG_RUNTIME_DIR:path.join(work,'xdg')};
    a.ok(env.DISPLAY && env.XAUTHORITY);
    fs.mkdirSync(env.XDG_RUNTIME_DIR,{mode:0o700});
    const app = await _electron.launch({executablePath:image,args:[`--user-data-dir=${work}/profile`],
        env,chromiumSandbox:true,timeout:30000});
    const child = app.process();
    const exit = child.exitCode===null && child.signalCode===null ? once(child,'exit') : Promise.resolve([child.exitCode,child.signalCode]);
    try {
        const page=await app.firstWindow();
        await expect(page.getByRole('heading',{name:'Device overview'})).toBeVisible({timeout:10000});
        const before=await attestLive({app,image,work,expected,builtExeHash,asar});
        const sameProcessSamples=await sampleStableMain(before);
        const after=await attestLive({app,image,work,expected,builtExeHash,asar});
        a.deepEqual(after,before,'the measured process or package changed');
        const {mount,mountType}=before;
        await app.close();
        a.deepEqual(await exit,[0,null]);
        for(let i=0;i<50&&fsType(mount);i++) await new Promise(r=>setTimeout(r,50));
        a.equal(fsType(mount),'');
        a.equal(digest(image),expected);
        console.log(JSON.stringify({kind:'same-job-appimage-gui',artifactSHA256:expected,asarSHA256:ASAR,
            runningExecutableSHA256:builtExeHash,sameProcessSamples,filesystem:mountType,normalExit:true,chromiumSandboxEnabled:true,mountReleased:true,
            releaseAcceptance:false,fullMemoryQualification:false}));
    } finally { if(child.exitCode===null && child.signalCode===null) await app.close(); }
}

module.exports={digest,admit,attestLive,ASAR};
if(require.main===module) main(process.argv.slice(2)).catch(e=>{
    console.error('same-job GUI check rejected:',e.message);
    process.exitCode=1;
});
