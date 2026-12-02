'use strict';
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {once} = require('node:events');
const {realpathSync} = require('node:fs');
const path = require('node:path');
const root = realpathSync(process.argv[2]), image = realpathSync(process.argv[3]), work = realpathSync(process.argv[4]);
const { _electron, expect } = require(path.join(root, 'node_modules/@playwright/test'));
const fsType = function (mount) {
    try { return execFileSync('/usr/bin/findmnt', ['--mountpoint', mount, '-nro', 'FSTYPE'], {encoding:'utf8',timeout:2000}).trim(); }
    catch (e) { if (e.status===1 && !e.signal && !e.stdout) return ''; throw e; }
};
(async () => {
    assert.notEqual(process.getuid(), 0);
    const env = {...process.env,HOME:work,TMPDIR:work,XDG_CONFIG_HOME:path.join(work,'config'),XDG_CACHE_HOME:path.join(work,'cache')};
    for (const key of ['APPIMAGE_EXTRACT_AND_RUN','FUSERMOUNT_PROG','ELECTRON_DISABLE_SANDBOX','ELECTRON_RUN_AS_NODE','NODE_OPTIONS']) delete env[key];
    const app = await _electron.launch({ executablePath:image, args:[`--user-data-dir=${work}/profile`], env, chromiumSandbox:true, timeout:30000 });
    const child = app.process();
    const exit = child.exitCode===null ? once(child,'exit') : Promise.resolve([child.exitCode, child.signalCode]);
    let mount;
    try {
        const record = await app.evaluate(({app,BrowserWindow})=>({
            pid:process.pid,version:app.getVersion(),packaged:app.isPackaged,mount:process.env.APPDIR,image:process.env.APPIMAGE,
            noSandbox:process.argv.includes('--no-sandbox'),
            sandbox:BrowserWindow.getAllWindows()[0]?.webContents.getLastWebPreferences()?.sandbox
        }));
        assert.equal(record.version,'0.6.0');
        assert.equal(record.packaged,true);
        assert.equal(record.image,image);
        assert.equal(record.noSandbox,false);
        assert.equal(record.sandbox,true);
        mount = realpathSync(record.mount);
        assert.equal(path.dirname(mount),work);
        const type=fsType(mount);
        assert.match(type,/^fuse(?:\.|$)/);
        const page=await app.firstWindow();
        await expect(page.getByRole('heading',{name:'Device overview'})).toBeVisible({timeout:10000});
        assert.ok(Number.isSafeInteger(record.pid) && record.pid>1);
        const witness=JSON.parse(execFileSync('/usr/bin/python3',['-IB',path.join(__dirname,'maps.py'),String(record.pid),mount,realpathSync(process.argv[5])],{encoding:'utf8',timeout:12000}));
        await app.close();
        assert.deepEqual(await exit,[0,null]);
        for(let i=0;i<50&&fsType(mount);i++) await new Promise(r=>setTimeout(r,50));
        assert.equal(fsType(mount),'');
        console.log(JSON.stringify({case:'native-fuse-gui',version:record.version,filesystem:type,normalExit:true,chromiumSandbox:true,mountReleased:true,releaseAcceptance:false,launcherAndMainSharePid:child.pid===record.pid,witness}));
    } finally { if(child.exitCode===null && !child.signalCode) await app.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
