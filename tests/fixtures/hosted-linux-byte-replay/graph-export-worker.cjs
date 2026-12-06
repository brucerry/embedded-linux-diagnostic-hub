'use strict';
const a=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {createHash}=require('node:crypto');
const formats=['svg','png','pdf'];
const filename=f=>'automation-flow-active.'+f;
function workerWatch(page){
    const records=[];
    const onWorker=worker=>{
        const row={worker,closed:false};
        records.push(row);
        worker.once('close',()=>{row.closed=true;});
    };
    page.on('worker',onWorker);
    return {records, dispose:()=>page.off('worker',onWorker)};
}
function checkWorkers(page,watch,base,expected,url){
    const rows=watch.records.slice(base);
    a.equal(rows.length,expected);
    const expectedUrl=new URL(url);
    for(const {worker,closed} of rows){
        const u=new URL(worker.url());
        a.equal(u.protocol,expectedUrl.protocol);a.equal(u.hostname,expectedUrl.hostname);
        a.match(u.pathname,/\/assets\/export\.worker-[A-Za-z0-9_-]+\.js$/);
        a.equal(closed,true);a.equal(page.workers().includes(worker),false);
    }
}
function inspect(format,name,data){
    a.ok(formats.includes(format));a.equal(name,filename(format));
    a.ok(Buffer.isBuffer(data)&&data.length>=32&&data.length<=8*1024*1024);
    if(format==='svg'){
        const s=data.toString('utf8');a.match(s,/<svg[\s>]/);a.match(s,/<\/svg>\s*$/);
        a.ok(s.includes('hub-fixture-rearm-new'));a.doesNotMatch(s,/<script[\s>]|<foreignObject[\s>]/i);
    }else if(format==='png'){
        a.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
        a.equal(data.subarray(12,16).toString(),'IHDR');
        const w=data.readUInt32BE(16), h=data.readUInt32BE(20);
        a.ok(w>0&&h>0&&w*h<=16_000_000);
    }else{
        a.match(data.subarray(0,12).toString(),/^%PDF-1\.[0-9]/);
        a.match(data.subarray(-64).toString(),/%%EOF\s*$/);
    }
    return {format,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')};
}
async function runExports({app,page,expect,dialog,stage,root,rendererPid,observe}){
    stage('graph-export-register');
    const dir=fs.mkdtempSync(path.join(root,'graph-downloads-'));
    const watch=workerWatch(page), base=page.workers();
    const symbol='hub-test-private-graph-downloads';
    await app.evaluate(({BrowserWindow},{rendererPid,dir,formats,symbol})=>{
        const key=Symbol.for(symbol);
        if(globalThis[key])throw Error('Graph observation already present');
        const win=BrowserWindow.getAllWindows().find(w=>w.webContents.getOSProcessId()===rendererPid);
        if(!win)throw Error('Owned renderer missing');
        const contents=win.webContents,s=contents.session;
        const state={rows:[],error:null};
        const listen=(event,item,source)=>{
            const format=formats[state.rows.length],name='automation-flow-active.'+format;
            const blob=new URL(item.getURL());
            if(!format||source!==contents||item.getFilename()!==name||blob.protocol!=='blob:'){
                state.error='Unexpected graph download';
                event.preventDefault();
                return;
            }
            const destination=dir+'/'+name;
            const receipt={name,state:'started',bytes:null};
            state.rows.push(receipt);
            item.setSavePath(destination);
            item.once('done',(_event,outcome)=>{receipt.state=outcome;receipt.bytes=item.getReceivedBytes();});
        };
        s.on('will-download',listen);
        globalThis[key]={state,remove:()=>s.off('will-download',listen)};
    },{rendererPid,dir,formats,symbol});
    const status=()=>app.evaluate((_k,symbol)=>globalThis[Symbol.for(symbol)].state,symbol);
    const output=[];
    try{
        for(const [i,format] of formats.entries()){
            stage('graph-export-'+format);
            const workers=watch.records.length;
            await dialog.getByRole('button',{name:'Export '+format.toUpperCase(),exact:true}).click({timeout:5000});
            await expect(dialog.getByRole('status',{name:'Flow export status',exact:true}))
                .toContainText(format.toUpperCase()+' exported',{timeout:12000});
            stage('graph-download-'+format);
            await expect.poll(async()=>{const s=await status();a.equal(s.error,null);return s.rows[i]?.state;},{timeout:5000}).toBe('completed');
            const s=await status();a.equal(s.rows.length,i+1);a.equal(s.error,null);
            const name=filename(format), location=path.join(dir,name), f=fs.lstatSync(location);
            a.ok(f.isFile()&&!f.isSymbolicLink()&&f.nlink===1&&f.size<=8*1024*1024);
            const verified=inspect(format,s.rows[i].name,fs.readFileSync(location));
            a.equal(s.rows[i].bytes,verified.bytes);
            stage('graph-worker-'+format);
            await expect.poll(()=>watch.records.slice(workers).filter(x=>x.closed).length,{timeout:5000}).toBe(1);
            checkWorkers(page,watch,workers,1,page.url());
            a.deepEqual(page.workers(),base);
            stage('graph-retain-'+format);
            await observe(format);
            output.push({...verified,workerClosed:true});
        }
        checkWorkers(page,watch,0,3,page.url());a.deepEqual(page.workers(),base);
        a.deepEqual(fs.readdirSync(dir).sort(),formats.map(filename).sort());
        return output;
    }finally{
        watch.dispose();
        await app.evaluate((_k,symbol)=>{const key=Symbol.for(symbol);globalThis[key].remove();delete globalThis[key];},symbol);
    }
}
module.exports={runExports,inspect,workerWatch,checkWorkers,formats};
