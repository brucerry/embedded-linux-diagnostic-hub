'use strict';
const { execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const [root,input,work,mi,receipt,delivery,pinFile] = process.argv.slice(2);
assert.ok(delivery==='fuse'||delivery==='extracted-local-control');
const pinned=JSON.parse(fs.readFileSync(pinFile,'utf8'));
const stockImage='7229b9e18d6a07f032c84497218533fc43dd5e0e7047ecb1c6d93f08b368d3db';
assert.equal(pinned.artifact_sha256,stockImage);
const { _electron,expect }=require(path.join(root,'node_modules/@playwright/test'));
const MiB=Number(mi);
assert.ok([1,33].includes(MiB));
const take=require('./proc-memory.cjs');
function hash(bytes){return createHash('sha256').update(bytes).digest('hex');}
function crc32(bytes) {
    let c=0xffffffff;
    for(const v of bytes) { c^=v; for(let i=0;i<8;i++) c=(c>>>1)^((c&1)?0xedb88320:0); }
    return ((c^0xffffffff)>>>0).toString(16).padStart(8,"0");
}
const label=file=>fs.appendFileSync(path.join(work,'phase'),file+'\n',{flag:'a',mode:0o600});
(async()=>{
    const archive=path.join(delivery==='fuse'?path.join(path.dirname(input),'readback'):path.dirname(input),'resources/app.asar');
    if(delivery==='fuse')assert.equal(hash(fs.readFileSync(input)),stockImage);
    assert.equal(hash(fs.readFileSync(archive)),'b168e09a808436097ab8738579621763f5e0b929addf07d7a60a6e6540fe9ade');
    execFileSync('/usr/bin/python3',['-IB',path.join(__dirname,'display-guard.py'),'--check-only'],{timeout:5000});
    const app=await _electron.launch({executablePath:input,chromiumSandbox:true,timeout:30000,
        args:['--ozone-platform=x11','--xdg-portal-required-version=999','--user-data-dir='+path.join(work,'profile')],
        env:{...process.env,HOME:work,TMPDIR:work}});
    const child=app.process();
    const exit=child.exitCode===null?once(child,'exit'):Promise.resolve([child.exitCode,child.signalCode]);
    let timer;
    try {
        const page=await app.firstWindow();
        await expect(page.getByRole('heading',{name:'Device overview'})).toBeVisible({timeout:15000});
        const role=await app.evaluate(({app,BrowserWindow})=>({
            packaged:app.isPackaged, main:process.pid, renderer:BrowserWindow.getAllWindows()[0].webContents.getOSProcessId(),
            browserSandbox:BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences()?.sandbox,
            sandbox:!process.argv.includes('--no-sandbox'), profile:app.getPath('userData'),
            image:process.env.APPIMAGE, mount:process.env.APPDIR, appPath:app.getAppPath(),
        }));
        assert.equal(role.packaged,true); assert.equal(role.sandbox,true); assert.equal(role.browserSandbox,true);
        assert.equal(role.profile,path.join(work,'profile')); assert.notEqual(role.renderer,role.main);
        function belongs(pid, ancestor) {
            for(let i=0;i<12&&Number.isSafeInteger(pid)&&pid>1;i++){
                if(pid===ancestor)return true;
                const line=fs.readFileSync('/proc/'+pid+'/stat','ascii');
                assert.ok(line.startsWith(pid+' (')&&line.length<=4096);
                const parent=Number(line.slice(line.lastIndexOf(') ')+2).trim().split(/\s+/)[1]);
                if(parent===pid)return false;
                pid=parent;
            }
            return false;
        }
        assert.ok(belongs(role.main,child.pid) && belongs(role.renderer,role.main));
        let mount=null, fsKind=null;
        const fsType=dir=>{
            try{return execFileSync('/usr/bin/findmnt',['--mountpoint',dir,'-nro','FSTYPE'],{encoding:'utf8',timeout:2500}).trim();}
            catch(e){if(e.status===1&&!e.signal&&!e.stdout)return '';throw e;}
        };
        if(delivery==='fuse'){
            assert.equal(role.image,input);
            mount=fs.realpathSync(role.mount);
            assert.equal(path.dirname(mount),work);
            fsKind=fsType(mount); assert.match(fsKind,/^fuse(?:\.|$)/);
        }else{
            mount=fs.realpathSync(path.dirname(input));
            assert.equal(role.image,undefined);
            assert.equal(fsType(mount),'');
        }
        assert.equal(role.appPath,path.join(mount,'resources','app.asar'));
        const witness=JSON.parse(execFileSync('/usr/bin/python3',['-IB',path.join(__dirname,'maps.py'),String(role.main),mount,pinFile],{encoding:'utf8',timeout:10000}));
        assert.equal(witness.artifactSHA256,stockImage);
        const ids=[role.main,role.renderer];
        const start=ids.map(pid=>take(pid,'capture'));
        const timeline=[]; let failed;
        const sample=(phase)=>{
            try {timeline.push({phase,at:performance.now(),roles:ids.map((pid,i)=>take(pid,start[i].startTick))});}
            catch(e){failed=e;}
        };
        let phase='capture';
        label(phase);sample('baseline'); const cycleStart=performance.now();
        timer=setInterval(()=>sample(phase),250);
        const seed=new Uint8Array(16128).fill(65);
        assert.ok(typeof window==='undefined');
        const result=await page.evaluate(require('./write-read.cjs'),{MiB,crc32:crc32(seed),lastCrc32:crc32(seed.subarray(0,(MiB*1024*1024)%seed.length))});
        assert.equal(result.bytes,MiB*1024*1024);
        phase='export'; label(phase);
        await page.getByRole('button',{name:'Automation',exact:true}).click();
        const flow=page.getByRole('region',{name:'Automation',exact:true});
        await flow.getByRole('navigation',{name:'Automation setup steps'}).getByRole('button',{name:/Connection/}).click();
        await flow.getByLabel('Automation transport',{exact:true}).selectOption('serial');
        const results=flow.locator('[aria-label="Stored Serial captures"]');
        await expect(results.getByRole('heading',{name:'Stored Serial results'})).toBeVisible();
        await expect(results.getByText('Owned storage fixture',{exact:true})).toBeVisible();
        const out=path.join(work,'capture-1.json');
        await results.getByRole('button',{name:'Download QA results',exact:true}).click();
        execFileSync('/usr/bin/python3',['-IB',path.join(__dirname,'save-dialog.py'),String(role.main),out,'save'],
            {env:process.env,encoding:'utf8',timeout:12000});
        await expect(results.getByText('Export saved.',{exact:true})).toBeVisible({timeout:25000});
        const fd=fs.openSync(out,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
        let data;
        try {
            const s=fs.fstatSync(fd); assert.ok(s.isFile()&&s.uid===process.getuid()&&s.size>0&&s.size<=80*1024**2);
            data=fs.readFileSync(fd);
            assert.equal(data.byteLength,s.size);
        } finally { fs.closeSync(fd); }
        const saved=JSON.parse(data);assert.equal(saved.captures.length,1);
        const captured=saved.captures[0];assert.equal(captured.capture.id,result.id);
        let got=0;const actual=createHash('sha256'),expected=createHash('sha256');
        for(const obs of captured.rawObservations){
            const bytes=Buffer.from(obs.base64,'base64');got+=bytes.length;actual.update(bytes);
        }
        for(let offset=0;offset<result.bytes;offset+=seed.length)expected.update(seed.subarray(0,Math.min(seed.length,result.bytes-offset)));
        assert.equal(got,result.bytes);
        const digest=actual.digest('hex');assert.equal(digest,expected.digest('hex'));
        const preCleanup=performance.now(); phase='cleanup';label(phase);
        await page.evaluate(async (id)=>{
            const r=await window.diagnosticHub.captureStorage({op:'delete',id});
            if(!r.ok)throw Error('serial cleanup rejected');
            const l=await window.diagnosticHub.captureStorage({op:'page',limit:50});
            if(!l.ok||l.value.records.length)throw Error('serial catalog not empty');
        }, result.id);
        assert.equal(hash(fs.readFileSync(out)),hash(data));
        const cycleMs=Math.round(performance.now()-cycleStart), cleanupMs=Math.round(performance.now()-preCleanup);
        await new Promise(resolve=>setTimeout(resolve,1000));
        sample('quiescent');
        clearInterval(timer);timer=undefined;
        if(failed)throw Error('process sampler lost identity or counter');
        assert.ok(timeline.length>=4);
        assert.equal(hash(fs.readFileSync(archive)),'b168e09a808436097ab8738579621763f5e0b929addf07d7a60a6e6540fe9ade');
        label('exit');
        await app.close();assert.deepEqual(await exit,[0,null]);
        if(delivery==='fuse'){
            for(let i=0;i<60&&fsType(mount);i++)await new Promise(r=>setTimeout(r,50));
            assert.equal(fsType(mount),''); assert.equal(hash(fs.readFileSync(input)),stockImage);
        }
        const peaks=ids.map((_pid,i)=>Math.max(...timeline.map(x=>x.roles[i].VmRSS)));
        fs.writeFileSync(receipt,JSON.stringify({MiB,...result,digest,normalExit:true,delivery,fsKind,cycleMs,cleanupMs,stockImage,resourceScope:'main and renderer RSS only',
            exportExact:true,captureDeleted:true,sandbox:true,baselineRss:start.map(x=>x.VmRSS),peakRss:peaks,
            sampleCount:timeline.length,quiescentRss:timeline.at(-1).roles.map(x=>x.VmRSS),realSerialSource:false,
            releaseAcceptance:false,transport:'synthetic serial-tagged production storage IPC'})+'\n',{flag:'wx',mode:0o600});
        fs.writeFileSync(path.join(work,'samples.json'),JSON.stringify(timeline)+'\n',{flag:'wx',mode:0o600});
    } finally {
        if(timer)clearInterval(timer);
        if(child.exitCode===null&&!child.signalCode)await app.close();
    }
})().catch(e=>{console.error(String(e.stack??e).split('\n').slice(0,6).map(s=>s.slice(0,180)).join('\n'));process.exitCode=1;});
