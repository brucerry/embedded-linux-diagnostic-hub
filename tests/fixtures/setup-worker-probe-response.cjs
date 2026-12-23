'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
function parseProbe(bytes,expected){
    assert.ok(Buffer.isBuffer(bytes)&&bytes.length<=65536&&bytes.length>=2&&bytes.length%2===0&&bytes[0]===255&&bytes[1]===254);
    const lines=bytes.subarray(2).toString('utf16le').split('\r\n');
    assert.equal(lines.shift(),'[setup]');assert.equal(lines.pop(),'');
    const result=Object.create(null);
    for(const l of lines){
        const m=/^([A-Za-z][A-Za-z0-9]*)=([^\x00-\x1f\x7f-\x9f]*)$/.exec(l);
        assert.ok(m&&!Object.hasOwn(result,m[1]));result[m[1]]=m[2];
    }
    assert.equal(result.product,'DiagnosticHub');
    if(result.ok==='0'){
        assert.deepEqual(Object.keys(result).sort(),['message','ok','product']);
        return /^spawnSync powershell\.exe ENOENT$/.test(result.message)?'powershell-not-found':'worker-refused';
    }
    assert.equal(result.ok,'1');
    const keys=['product','ok','root','state','installedVersion','candidateVersion','actions','profile','reviewToken','options','needsRepair',
        'caninstall','canlaunch','canrepair','canupdate','canrollback','canfinalize','canfinishremove','startMenu','desktop','launch','message'];
    assert.deepEqual(Object.keys(result).sort(),keys.sort());
    assert.ok(equal(result.root,expected.root)&&equal(result.profile,expected.profile));
    for(const [k,v] of Object.entries({state:'new',installedVersion:'',candidateVersion:expected.version,actions:'install',options:'[object Object]',needsRepair:'false',
        caninstall:'1',canlaunch:'0',canrepair:'0',canupdate:'0',canrollback:'0',canfinalize:'0',canfinishremove:'0',startMenu:'1',desktop:'0',launch:'0',message:'Ready for a new current-user installation.'}))
        assert.equal(result[k],v);
    assert.match(result.reviewToken,/^[a-f0-9]{64}$/);
    return 'new-probe-returned';
}
module.exports={parseProbe};
async function lookup(){
    // Fixed read-only lookup in the same restricted standard account and cwd.
    // Do not add PATH, retry, use a full path, or force-close a slow process.
    const {spawn}=require('node:child_process');
    assert.ok(!Object.keys(process.env).some(k=>k.toUpperCase()==='PATH'));
    const command="[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$OutputEncoding=[Console]::OutputEncoding;[Console]::WriteLine('HUB_SETUP_WORKER_LOOKUP_OK')";
    const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let out='',err=0,count=0,overflow=false,expired=false;
    child.stdout.on('data',b=>{count+=b.length;if(count>1024)overflow=true;else out+=b.toString('utf8');});
    child.stderr.on('data',b=>{err+=b.length;if(err>1024)overflow=true;});
    const timer=setTimeout(()=>{expired=true;},15000);
    try{
        let spawnError;
        const terminal=await new Promise(resolve=>{
            child.once('error',e=>{spawnError=e;});
            child.once('close',(code,signal)=>resolve({code,signal}));
        });
        if(expired||overflow)throw Error('Lookup nonpass.');
        if(spawnError){
            if(spawnError.code==='ENOENT'&&terminal.signal===null){console.log('HUB_SETUP_WORKER_LOOKUP=not-found');return;}
            throw Error('Lookup refused.');
        }
        assert.equal(terminal.code,0);assert.equal(terminal.signal,null);assert.equal(err,0);
        assert.match(out,/^HUB_SETUP_WORKER_LOOKUP_OK\r?\n$/);
        console.log('HUB_SETUP_WORKER_LOOKUP=found');
    }finally{clearTimeout(timer);}
}
if(require.main===module&&process.argv.length===3&&process.argv[2]==='--lookup'){
    lookup().catch(()=>{console.error('HUB_SETUP_WORKER_LOOKUP=nonpass');process.exitCode=1;});
}else if(require.main===module){
    try{
        const [file,root,profile,version]=process.argv.slice(2);
        assert.equal(process.argv.length,6);
        const st=fs.lstatSync(file);
        assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.size<=65536&&equal(fs.realpathSync.native(file),path.resolve(file)));
        const result=parseProbe(fs.readFileSync(file),{root,profile,version});
        console.log('HUB_SETUP_WORKER_RESPONSE='+result);
        if(result!=='new-probe-returned')process.exitCode=1;
    }catch{console.error('HUB_SETUP_WORKER_RESPONSE=invalid');process.exitCode=1;}
}
