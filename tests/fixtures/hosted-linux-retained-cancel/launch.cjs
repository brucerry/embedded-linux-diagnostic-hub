'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {once}=require('node:events');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {verifyResults}=require('./check-results.cjs');
const digest=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');

async function main(args) {
    assert.equal(args.length,4);
    const [project,image,work]=args.slice(0,3).map(p=>fs.realpathSync(p));
    const expected=args[3];
    assert.match(expected,/^[a-f0-9]{64}$/);
    assert.notEqual(process.getuid(),0);
    for (const name of [work,path.dirname(work)]) {
        const s=fs.lstatSync(name);
        assert.ok(s.isDirectory() && s.uid===process.getuid() && (s.mode & 0o777)===0o700);
    }
    assert.deepEqual(fs.readdirSync(work),[]);
    assert.equal(digest(image),expected);
    const { _electron,expect }=require(path.join(project,'node_modules/@playwright/test'));
    const env={PATH:'/usr/bin:/bin',LANG:'C.UTF-8',DISPLAY:process.env.DISPLAY,XAUTHORITY:process.env.XAUTHORITY,
        HOME:work,TMPDIR:work,XDG_CONFIG_HOME:path.join(work,'config'),
        XDG_CACHE_HOME:path.join(work,'cache'),XDG_DATA_HOME:path.join(work,'data'),
        XDG_RUNTIME_DIR:path.join(work,'xdg'),XDG_SESSION_TYPE:'x11',GTK_USE_PORTAL:'0',
        DBUS_SESSION_BUS_ADDRESS:'unix:path='+path.join(work,'xdg','absent-bus'),
        HUB_TEST_WORK:work,HUB_RETAINED_CANCEL_PROOF_DIR:work};
    assert.ok(env.DISPLAY&&env.XAUTHORITY);
    fs.mkdirSync(env.XDG_RUNTIME_DIR,{mode:0o700});
    execFileSync('/usr/bin/python3',['-IB',path.join(__dirname,'display-guard.py'),'--check-only'],
        {env,timeout:5000});
    process.chdir(work);
    const app=await _electron.launch({executablePath:image,env,chromiumSandbox:true,timeout:30000,
        args:[`--user-data-dir=${work}/profile`,'--ozone-platform=x11','--xdg-portal-required-version=999']});
    const child=app.process();
    const exit=child.exitCode===null&&child.signalCode===null?once(child,'exit'):
        Promise.resolve([child.exitCode,child.signalCode]);
    let closed=false;
    try {
        const page=await app.firstWindow();
        await expect(page.getByRole('heading',{name:'Device overview'})).toBeVisible({timeout:10000});
        const identity=await app.evaluate(({app,BrowserWindow})=>{
            const options=BrowserWindow.getAllWindows()[0]?.webContents.getLastWebPreferences();
            return {packaged:app.isPackaged,image:process.env.APPIMAGE,mount:process.env.APPDIR,
                mainPid:process.pid,rendererSandbox:options?.sandbox,isolated:options?.contextIsolation,
                bypass:process.argv.some(x=>['--no-sandbox','--disable-setuid-sandbox'].includes(x.split('=')[0]))};
        });
        assert.equal(identity.image,image);
        assert.equal(identity.packaged,true);
        assert.equal(identity.rendererSandbox,true);
        assert.equal(identity.isolated,true);
        assert.equal(identity.bypass,false);
        assert.ok(Number.isSafeInteger(identity.mainPid)&&identity.mainPid>1);
        const mount=fs.realpathSync(identity.mount);
        assert.equal(path.dirname(mount),work);
        const fsType=execFileSync('/usr/bin/findmnt',['--mountpoint',mount,'-nro','FSTYPE'],
            {encoding:'utf8',timeout:2500}).trim();
        assert.ok(fsType==='fuse'||fsType.startsWith('fuse.'));
        const asar=digest(path.join(mount,'resources/app.asar'));
        const outcome=await verifyResults(page,expect,identity,work,env);
        await app.close();closed=true;
        assert.deepEqual(await exit,[0,null]);
        for(let i=0;i<60&&fs.existsSync(mount);i++)await new Promise(r=>setTimeout(r,50));
        assert.equal(fs.existsSync(mount),false);
        process.stdout.write(JSON.stringify({schema:1,appImageSha256:expected,asarSha256:asar,cleanExit:true,
            ...outcome})+'\n');
    } finally { if(!closed)await app.close().catch(()=>{}); }
}
main(process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=1;});
