'use strict';
const assert = require('node:assert/strict');
const { REVIEW, checkArchive, snapshotLoadedSsh, checkRuntime } = require('./ssh-provenance.cjs');
const {probe,requireAggregateStartup}=require('./staged-soak-admission.cjs');
const {exactFixture}=require('./exact-bulk.cjs');
const {ownedLayout,clearOwnedCapture}=require('./owned-capture-cleanup.cjs');
const {execFileSync} = require('node:child_process');
const {once} = require('node:events');
const {createHash} = require('node:crypto');
const {realpathSync,readFileSync,lstatSync,constants,openSync,fstatSync,closeSync} = require('node:fs');
const path = require('node:path');
const mark=require('./stage.cjs').marker(process.argv[8]);
mark('input');
const root = realpathSync(process.argv[2]), image = realpathSync(process.argv[3]), work = realpathSync(process.argv[4]);
const mode=process.argv[6];
assert.ok(['normal','forced'].includes(mode));
const want='3029cbedd145f2a49bfa249edbc65245a8920badeaf1fd5a7aeaba72ee449f57';
const source='d883ccc7af6c95bd2510eda1b1bbe9ab91bee330';
const receipt=process.argv[7];
const shaFile=p=>execFileSync('/usr/bin/sha256sum',[p],{encoding:'utf8',timeout:6000}).slice(0,64);
function readOwned(file, cap) {
    assert.equal(realpathSync(file),file);
    const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try {
        const st=fstatSync(fd);
        assert.ok(st.isFile()&&st.uid===process.getuid()&&st.size>0&&st.size<=cap);
        const bytes=readFileSync(fd);
        assert.equal(bytes.length,st.size);
        return bytes;
    } finally { closeSync(fd); }
}
const pinned=JSON.parse(readFileSync(realpathSync(process.argv[5]),'utf8'));
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const { _electron, expect } = require(path.join(root, 'node_modules/@playwright/test'));
const fsType = function (mount) {
    try { return execFileSync('/usr/bin/findmnt', ['--mountpoint', mount, '-nro', 'FSTYPE'], {encoding:'utf8',timeout:2000}).trim(); }
    catch (e) { if (e.status===1 && !e.signal && !e.stdout) return ''; throw e; }
};
(async () => {
    assert.notEqual(process.getuid(), 0);
    assert.equal(pinned.artifact_sha256,want);
    assert.equal(shaFile(image),want);
    assert.equal(execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),source);
    const admittedSsh=checkArchive(root,path.join(path.dirname(image),'readback/resources/app.asar'));
    mark('display');
    execFileSync('/usr/bin/python3',['-IB',path.join(__dirname,'display-guard.py'),'--check-only'],{timeout:3000});
    const env = {...process.env,HOME:work,TMPDIR:work,XDG_CONFIG_HOME:path.join(work,'config'),XDG_CACHE_HOME:path.join(work,'cache')};
    for (const key of ['APPIMAGE_EXTRACT_AND_RUN','FUSERMOUNT_PROG','ELECTRON_DISABLE_SANDBOX','ELECTRON_RUN_AS_NODE','NODE_OPTIONS']) delete env[key];
    mark("launch");
    const app = await _electron.launch({ executablePath:image, args:['--ozone-platform=x11','--xdg-portal-required-version=999',`--user-data-dir=${work}/profile`,...(mode==='forced'?['--js-flags=--expose-gc']:[])], env, chromiumSandbox:true, timeout:30000 });
    const child = app.process();
    const exit = child.exitCode===null ? once(child,'exit') : Promise.resolve([child.exitCode, child.signalCode]);
    let mount;
    try {
        mark("runtime");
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
        const stamp=()=>Number(process.hrtime.bigint())/1e6;
        const admission=await probe(page);
        assert.throws(()=>requireAggregateStartup(admission), /Packaged renderer does not expose the aggregate fixture cold-baseline hook/);
        await expect(page.getByRole('heading',{name:'Device overview'})).toBeVisible({timeout:10000});
        assert.ok(Number.isSafeInteger(record.pid) && record.pid>1);
        mark("fixture");
        const {gatewayFixture}=await import(path.join(root,'tests/fixtures/gateway.ts'));
        const {consoleFixture}=await import(path.join(__dirname,'ssh-bulk.ts'));
        const model=consoleFixture({fragment:16384});
        const wire=await gatewayFixture(undefined,model);
        let consoleEvidence;
        const profile=path.join(work,'profile'), session=process.env.HUB_ROUNDTRIP_ROOT;
        await app.evaluate(({app})=>app.getPath('userData')).then(displayedProfile=>ownedLayout({root:session,lane:work,profile,mode,displayedProfile}));
        try {
            assert.equal(wire.options.host,'127.0.0.1');
            await page.getByRole('button',{name:'Connect device',exact:true}).click({timeout:4500});
            const modal=page.getByRole('dialog',{name:'Connect a Linux device',exact:true});
            for(const [label,value] of [
                ['Hostname or IP address',wire.options.host],['Port',String(wire.options.port)],
                ['SSH username',wire.options.username],
            ]) await modal.getByLabel(label,{exact:true}).fill(value);
            await modal.getByLabel('Authentication',{exact:true}).selectOption('password');
            await modal.getByLabel('Password',{exact:true}).fill(wire.options.password);
            await modal.getByRole('button',{name:'Connect via SSH',exact:true}).click({timeout:4000});
            const trust=modal.getByRole('alertdialog');
            await expect(trust.locator('.host-fingerprint').last().locator('code')).toHaveText(wire.pinned,{timeout:8000});
            await expect(trust.locator('strong')).toHaveText('127.0.0.1:'+wire.options.port);
            await trust.getByRole('button',{name:'Trust device',exact:true}).click({timeout:4000});
            await expect(modal).not.toBeVisible({timeout:10000});
            await expect(page.locator('.connection-button')).toHaveAttribute('data-connection','connected');
            await page.getByRole('button',{name:'Automation',exact:true}).click({timeout:4000});
            const flow=page.getByRole('region',{name:'Automation',exact:true});
            const stage=name=>flow.getByRole('navigation',{name:'Automation setup steps'}).getByRole('button',{name:new RegExp(name)}).click({timeout:4000});
            await stage('Connection');
            await flow.getByLabel('Automation transport',{exact:true}).selectOption('ssh');
            await flow.getByLabel('SSH execution mode',{exact:true}).selectOption('console');
            await flow.getByLabel('SSH shell prompt alternatives',{exact:true}).fill('fixture:/root# ');
            const results=flow.getByRole('region',{name:'Stored SSH console results',exact:true});
            await expect(results.locator('.console-result-card')).toHaveCount(0);
            await stage('Commands');
            await flow.getByLabel('Enabled',{exact:true}).check();
            await flow.getByLabel('Command 1 script',{exact:true}).fill('fixture_bulk');
            await stage('Timing');
            await flow.getByLabel('Command timeout',{exact:true}).fill('60');
            await flow.getByLabel('Command 1 delay',{exact:true}).fill('0');
            await stage('Review');
            const list=async()=>{
                const result=await page.evaluate(()=>window.diagnosticHub.consoleStorage({op:'list',limit:50}));
                assert.equal(result.ok,true);
                assert.equal(result.value.next,null);
                return result.value.captures;
            };
            assert.deepEqual(await list(),[]);
            mark("capture");
            const started=stamp();
            await flow.getByRole('button',{name:'Run once',exact:true}).click({timeout:4000});
            await expect(flow.locator('.automation-state')).toContainText('Flow finished',{timeout:65000});
            await expect(results.locator('.console-result-card')).toHaveCount(1,{timeout:5000});
            await expect(results.locator('.console-result-card')).toContainText('Capture complete');
            const captured=stamp();
            mark('export');
            await results.getByLabel('Search all stored console output',{exact:true}).fill('hello from normal fixture initialization');
            await expect(results.locator('.console-result-card')).toHaveCount(1,{timeout:5000});
            await results.getByRole('button',{name:'Preview flow',exact:true}).click({timeout:4000});
            await expect(results.getByRole('region',{name:'Console flow preview'})).toContainText('hello from normal fixture initialization');
            await results.locator('.console-result-card').getByRole('checkbox').check({timeout:4000});
            await results.getByLabel('Console export scope',{exact:true}).selectOption('selected');
            await results.getByLabel('Console export format',{exact:true}).selectOption('json');
            const output=path.join(work,'capture-1.json');
            assert.equal(process.env.HUB_ROUNDTRIP_OUT,output);
            await results.getByRole('button',{name:'Export console evidence',exact:true}).click({timeout:4000});
            execFileSync('/usr/bin/python3',['-IB',path.join(__dirname,'save-dialog.py'),String(record.pid),output,'save'],
                {env:process.env,encoding:'utf8',timeout:12000});
            await expect(results.getByText('Export saved.',{exact:true})).toBeVisible({timeout:15000});
            const saved=stamp();
            mark('integrity');
            const card=results.locator('.console-result-card');
            const id=(await card.getByRole('checkbox').getAttribute('aria-label')).split(' ').at(-1);
            assert.match(id,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
            const bytes=readOwned(output,96*1024**2);
            const data=JSON.parse(bytes);
            assert.equal(data.captures.length,1);
            const item=data.captures[0];
            assert.equal(item.capture.header.id,id);
            assert.equal(item.capture.state,'complete');
            assert.equal(item.capture.shellClosed,true);
            const payload=exactFixture(item.records);
            const journal=path.join(profile,'console-captures-v2',id,'raw.jsonl');
            const raw=readOwned(journal,96*1024**2);
            const lines=raw.toString('utf8').trimEnd().split('\n');
            assert.equal(lines.length,item.records.length);
            for(let i=0;i<lines.length;i++) assert.deepEqual(JSON.parse(lines[i]),item.records[i],'export differs from committed journal');
            assert.equal(model.state.commands.filter(c=>c==='fixture_bulk').length,1);
            assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId()),record.renderer);
            // The export was already validated while filtered. The selected cleanup
            // deliberately uses the unfiltered reconciling catalog, as verified locally.
            mark('cleanup_clear_filter');
            await results.getByLabel('Search all stored console output',{exact:true}).fill('');
            await clearOwnedCapture({root:session,lane:work,profile,mode,app,results,expect,list,id,output,trace:mark});
            mark('cleanup_journal_gone');
            assert.throws(()=>lstatSync(journal),{code:'ENOENT'});
            const cleaned=stamp();
            consoleEvidence={...payload,phaseMs:{start:0,captureComplete:captured-started,exportComplete:saved-started,cleanupComplete:cleaned-started}};
            await page.getByRole('button',{name:'Overview',exact:true}).click();
            await page.locator('.connection-button[data-connection="connected"]').click();
            await expect(page.locator('.connection-button')).toHaveAttribute('data-connection','disconnected',{timeout:10000});
        } catch(error) {
            // Do not echo Playwright locator assertions containing bulk fixture data.
            if(child.exitCode===null && !child.signalCode) await app.close();
            throw error;
        } finally {
            await wire.close();
        }
        const sshRuntime=await app.evaluate(snapshotLoadedSsh,{expectedArchive:path.join(mount,'resources/app.asar'),entries:Object.keys(REVIEW)});
        checkRuntime(sshRuntime,record.pid);
        assert.deepEqual(sshRuntime.witnessed,admittedSsh.hashes);
        mark("shutdown");
        const gcExposed=await page.evaluate(()=>typeof globalThis.gc==='function');
        assert.equal(gcExposed,mode==='forced','Renderer GC mode was not observed');
        const witness=JSON.parse(execFileSync('/usr/bin/python3',['-IB',path.join(__dirname,'maps.py'),String(record.pid),mount,realpathSync(process.argv[5])],{encoding:'utf8',timeout:12000}));
        assert.ok(Number.isSafeInteger(record.renderer) && record.renderer>1 && record.renderer!==record.pid);
        await app.close();
        assert.deepEqual(await exit,[0,null]);
        for(let i=0;i<50&&fsType(mount);i++) await new Promise(r=>setTimeout(r,50));
        assert.equal(fsType(mount),'');
        assert.equal(witness.artifactSHA256,pinned.artifact_sha256);
        assert.equal(shaFile(image),want);
        const fingerprint=hash({schema:1,source:'d883ccc7af6c95bd2510eda1b1bbe9ab91bee330',artifact:pinned.artifact_sha256,members:pinned.members,loader:pinned.host_loader,interpreter:pinned.interpreter,launch:'fuse',sandbox:true,mode,electron:record.electron,chrome:record.chrome,v8:record.v8});
        mark("receipt");
        const result={source,artifactSHA256:want,...consoleEvidence,mountedFSType:type,mountReleased:true,sshProvenance:{archiveSha:admittedSsh.sha256,loaded:sshRuntime.witnessed,alternate:0},openedFromPackagedUI:true,normalExit:true,chromiumSandbox:true,roleMode:mode};
        require('node:fs').writeFileSync(receipt,JSON.stringify(result)+'\n',{flag:'wx',mode:0o600});
        console.log(JSON.stringify({case:'native-fuse-gui',version:record.version,filesystem:type,normalExit:true,chromiumSandbox:true,mountReleased:true,releaseAcceptance:false,admission,launcherAndMainSharePid:child.pid===record.pid,consoleEvidence,mode,gcExposed,fingerprint,witness,run:{mount:hash(mount),profile:hash(work+'/profile')}}));
    } finally { if(child.exitCode===null && !child.signalCode) await app.close(); }
})().catch(e=>{console.error(String(e.stack??e).split('\n').filter((line,i)=>i===0||/^\s+at /.test(line)).slice(0,8).map(line=>line.slice(0,240)).join('\n'));process.exitCode=1;});
