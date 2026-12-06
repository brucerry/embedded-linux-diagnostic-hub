'use strict';
const a=require('node:assert/strict'), path=require('node:path');
const {execFile}=require('node:child_process'), call=require('node:util').promisify(execFile);
const {performance}=require('node:perf_hooks'), {crc32}=require('node:zlib');
const {procSample}=require('./memory-pilot.cjs'), gapAudit=require('./sample-gaps.cjs');
const MiB=1;
const phases=['capture','export','cleanup','settle'];

function checks(result, digest) {
    a.equal(result.bytes,1024**2);
    a.equal(result.frames,Math.ceil(1024**2/16128));
    a.match(result.id,/^[a-zA-Z0-9_-]{1,128}$/);
    if(digest) {a.match(digest.digest,/^[a-f0-9]{64}$/);a.match(digest.fileDigest,/^[a-f0-9]{64}$/);}
}

async function createStorageCapture(page, tailMode=false) {
    a.equal(typeof tailMode,'boolean');
    const MiB=tailMode?33:1,tail=tailMode?'rawtail33mibmarker':'';
    const seed=new Uint8Array(16128).fill(65);
    const hex=b=>crc32(b).toString(16).padStart(8,'0');
    const last=seed.slice(0,(MiB*1024**2)%seed.length||seed.length);
    last.set(new TextEncoder().encode(tail),last.length-tail.length);
    const result=await page.evaluate(require('./write-read.cjs'),{MiB,crc32:hex(seed),lastCrc32:hex(last),tail});
    if(tailMode){
        a.equal(result.bytes,33*1024**2);a.equal(result.frames,Math.ceil(result.bytes/seed.length));
        a.match(result.id,/^[a-zA-Z0-9_-]{1,128}$/);
    } else checks(result);
    return result;
}

async function captureExportPilot(app,page,expect,identity,work,env,options={mode:"normal",ordinal:1}) {
    a.ok(['normal','forced'].includes(options.mode));
    a.ok([1,2].includes(options.ordinal));
    a.equal(await page.evaluate(()=>typeof globalThis.gc),options.mode==='forced'?'function':'undefined');
    a.equal(new URL(page.url()).protocol,'app:');
    const starts=[identity.mainPid,identity.rendererPid].map(n=>procSample(n).start);
    const pids=[identity.mainPid,identity.rendererPid], rows=[], windows=[];
    const _sample=phase=>{
        a.ok(rows.length<1000);
        rows.push({phase,at:performance.now(),rssBytes:pids.map((pid,i)=>procSample(pid,starts[i]).rssBytes)});
    };
    let phase, err, timer;
    function enter(next){
        a.equal(next,phases[windows.length]);
        if(windows.length)_sample(phase);
        const at=performance.now();
        if(windows.length)windows.at(-1).end=at;
        phase=next; windows.push({phase,start:at}); _sample(phase);
    }
    async function python(name, args, options){
        return call('/usr/bin/python3',['-IB',path.join(__dirname,name),...args],
            {encoding:'utf8',maxBuffer:8192,timeout:12000,env:options});
    }
    const digest=async(mode,row,out)=>JSON.parse((await call(process.execPath,
        [path.join(__dirname,'verify-export.cjs'),out,mode,row.id,String(row.bytes)],
        {encoding:'utf8',maxBuffer:4096,timeout:15000})).stdout);
    try {
        enter('capture');
        timer=setInterval(()=>{if(err)return;try{_sample(phase);}catch(e){err=e;}},250);
        const result=await createStorageCapture(page);
        enter('export');
        await page.getByRole('button',{name:'Automation',exact:true}).click({timeout:4000});
        const flow=page.getByRole('region',{name:'Automation',exact:true});
        await flow.getByRole('navigation',{name:'Automation setup steps'}).getByRole('button',{name:/Connection/}).click({timeout:4000});
        await flow.getByLabel('Automation transport',{exact:true}).selectOption('serial',{timeout:4000});
        const results=flow.locator('[aria-label="Stored Serial captures"]');
        await expect(results.getByText('Owned storage fixture',{exact:true})).toBeVisible({timeout:6000});
        const output=path.join(work,`capture-${options.ordinal}.json`);
        await results.getByRole('button',{name:'Download QA results',exact:true}).click({timeout:4000});
        await python('display-guard.py',['--check-only'],env);
        const ownedRoot=path.dirname(work);
        await python('save-dialog.py',[String(identity.mainPid),output,'save'],
            {...env,HUB_TEST_WORK:ownedRoot,HUB_ROUNDTRIP_ROOT:ownedRoot});
        await expect(results.getByText('Export saved.',{exact:true})).toBeVisible({timeout:15000});
        const evidence=await digest('verify',result,output);
        checks(result,evidence);
        enter('cleanup');
        await page.evaluate(async id=>{
            const r=await window.diagnosticHub.captureStorage({op:'delete',id});
            if(!r.ok) throw Error('capture deletion refused');
            const l=await window.diagnosticHub.captureStorage({op:'page',limit:50});
            if(!l.ok||l.value.records.length)throw Error('capture catalog not empty');
        },result.id);
        a.equal((await digest('file',result,output)).fileDigest,evidence.fileDigest);
        enter('settle');
        await new Promise(resolve=>setTimeout(resolve,1000));
        _sample(phase);windows.at(-1).end=performance.now();
        if(err) throw err;
        const final=await app.evaluate(({BrowserWindow})=>[process.pid,BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId()]);
        a.deepEqual(final,pids);
        return {kind:'capture-export-pilot',mode:options.mode,captureId:result.id,scope:'synthetic-serial-storage-ipc-and-native-save',
            bytes:result.bytes,frames:result.frames,exportDigest:evidence.fileDigest,captureDeleted:true,
            exportUnchanged:true,samples:rows.length,phaseGaps:gapAudit(rows,windows),
            rssScope:'main-and-primary-renderer-only',releaseAcceptance:false,fullMemoryQualification:false};
    } catch(e) {
        throw Error('capture/export pilot refused at '+(phase??'admission'),{cause:e});
    } finally {if(timer)clearInterval(timer);}
}
module.exports={captureExportPilot,checks,createStorageCapture};
