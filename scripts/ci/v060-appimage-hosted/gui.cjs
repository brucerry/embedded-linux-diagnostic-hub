'use strict';
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {once} = require('node:events');
const {createHash} = require('node:crypto');
const {realpathSync,readFileSync} = require('node:fs');
const path = require('node:path');
const root = realpathSync(process.argv[2]), image = realpathSync(process.argv[3]), work = realpathSync(process.argv[4]);
const mode=process.argv[6];
assert.ok(['normal','forced'].includes(mode));
const pinned=JSON.parse(readFileSync(realpathSync(process.argv[5]),'utf8'));
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const { _electron, expect } = require(path.join(root, 'node_modules/@playwright/test'));
const fsType = function (mount) {
    try { return execFileSync('/usr/bin/findmnt', ['--mountpoint', mount, '-nro', 'FSTYPE'], {encoding:'utf8',timeout:2000}).trim(); }
    catch (e) { if (e.status===1 && !e.signal && !e.stdout) return ''; throw e; }
};
(async () => {
    assert.notEqual(process.getuid(), 0);
    const env = {...process.env,HOME:work,TMPDIR:work,XDG_CONFIG_HOME:path.join(work,'config'),XDG_CACHE_HOME:path.join(work,'cache')};
    for (const key of ['APPIMAGE_EXTRACT_AND_RUN','FUSERMOUNT_PROG','ELECTRON_DISABLE_SANDBOX','ELECTRON_RUN_AS_NODE','NODE_OPTIONS']) delete env[key];
    const app = await _electron.launch({ executablePath:image, args:[`--user-data-dir=${work}/profile`,...(mode==='forced'?['--js-flags=--expose-gc']:[])], env, chromiumSandbox:true, timeout:30000 });
    const child = app.process();
    const exit = child.exitCode===null ? once(child,'exit') : Promise.resolve([child.exitCode, child.signalCode]);
    let mount;
    try {
        const record = await app.evaluate(({app,BrowserWindow})=>({
            pid:process.pid,electron:process.versions.electron,chrome:process.versions.chrome,v8:process.versions.v8,version:app.getVersion(),packaged:app.isPackaged,mount:process.env.APPDIR,image:process.env.APPIMAGE,
            renderer:BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId(),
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
        const gcExposed=await page.evaluate(()=>typeof globalThis.gc==='function');
        assert.equal(gcExposed,mode==='forced','Renderer GC mode was not observed');
        const witness=JSON.parse(execFileSync('/usr/bin/python3',['-IB',path.join(__dirname,'maps.py'),String(record.pid),mount,realpathSync(process.argv[5])],{encoding:'utf8',timeout:12000}));
        assert.ok(Number.isSafeInteger(record.renderer) && record.renderer>1 && record.renderer!==record.pid);
        const take=(pid,tick)=>JSON.parse(execFileSync('/usr/bin/python3',['-IB',path.join(__dirname,'sampler.py'),String(pid),tick],{encoding:'utf8',timeout:3500}));
        const base={main:take(record.pid,'capture'),renderer:take(record.renderer,'capture')};
        const samples=[];
        const census=async()=>{
            const ids=await app.evaluate(({app})=>app.getAppMetrics().map(m=>m.pid));
            return JSON.parse(execFileSync('/usr/bin/python3',['-IB',path.join(__dirname,'census.py'),String(record.pid),base.main.startTick,String(record.renderer),JSON.stringify(ids)],{encoding:'utf8',timeout:4500}));
        };
        const processCensus=[await census()];
        for(let i=0;i<3;i++){
            await page.getByRole('button',{name:'Automation',exact:true}).click({timeout:4000});
            await expect(page.getByRole('region',{name:'Automation',exact:true})).toBeVisible({timeout:4000});
            await page.getByRole('button',{name:'Overview',exact:true}).click({timeout:4000});
            await expect(page.getByRole('heading',{name:'Device overview'})).toBeVisible({timeout:4000});
            if(mode==='forced') await page.evaluate(()=>globalThis.gc());
            assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId()),record.renderer);
            const main=take(record.pid,base.main.startTick), renderer=take(record.renderer,base.renderer.startTick);
            samples.push({mainRSS:main.VmRSS,mainPeak:main.VmHWM,rendererRSS:renderer.VmRSS,rendererPeak:renderer.VmHWM});
        }
        processCensus.push(await census());
        await app.close();
        assert.deepEqual(await exit,[0,null]);
        for(let i=0;i<50&&fsType(mount);i++) await new Promise(r=>setTimeout(r,50));
        assert.equal(fsType(mount),'');
        assert.equal(witness.artifactSHA256,pinned.artifact_sha256);
        const fingerprint=hash({schema:1,source:'d883ccc7af6c95bd2510eda1b1bbe9ab91bee330',artifact:pinned.artifact_sha256,members:pinned.members,loader:pinned.host_loader,interpreter:pinned.interpreter,launch:'fuse',sandbox:true,mode,electron:record.electron,chrome:record.chrome,v8:record.v8});
        console.log(JSON.stringify({case:'native-fuse-gui',version:record.version,filesystem:type,normalExit:true,chromiumSandbox:true,mountReleased:true,releaseAcceptance:false,launcherAndMainSharePid:child.pid===record.pid,mode,gcExposed,fingerprint,witness,shortMemory:{cases:3,scope:'main-and-primary-renderer-only',gcInvocations:mode==='forced'?3:0,samples,processCensus,reviewedPolicy:false},run:{mount:hash(mount),profile:hash(work+'/profile')}}));
    } finally { if(child.exitCode===null && !child.signalCode) await app.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
