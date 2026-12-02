import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {rename,writeFile,readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
const title = 'Diagnostic Hub · Embedded Linux';
const url=process.argv[2];
assert.match(url,/^http:\/\/127\.0\.0\.1:[1-9][0-9]{1,4}\/index\.html$/);
const browser = spawn('/browser/chrome-headless-shell', [
    '--headless','--remote-debugging-pipe','--user-data-dir=/tmp/profile',
    '--disable-background-networking','--no-first-run','--no-default-browser-check','about:blank',
], {stdio:['ignore','ignore','inherit','pipe','pipe']});
const exit = new Promise(resolve=>browser.once('exit',(code,signal)=>resolve({code,signal})));
let pending = new Map(), seq=0, buffer='';
browser.stdio[4].setEncoding('utf8').on('data', chunk=>{
    buffer+=chunk;
    assert.ok(buffer.length<=1024**2);
    for(;;){
        const at=buffer.indexOf('\0');
        if(at<0) break;
        const data=JSON.parse(buffer.slice(0,at)); buffer=buffer.slice(at+1);
        const handler=pending.get(data.id);
        if(handler){ pending.delete(data.id); handler(data); }
    }
});
async function command(method,params={}, sessionId) {
    const id=++seq;
    return new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>{pending.delete(id);reject(new Error('CDP deadline: '+method));},3500);
        pending.set(id, data=>{
            clearTimeout(timeout);
            if(data.error) reject(new Error('CDP error: '+method+' '+data.error.code));
            else resolve(data.result);
        });
        browser.stdio[3].write(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})})+'\0');
    });
}
async function record(name,value) {
    await writeFile('/tmp/'+name+'.tmp',JSON.stringify(value)+'\n',{flag:'wx',mode:0o600});
    await rename('/tmp/'+name+'.tmp','/tmp/'+name);
}
try {
    const about=await command('Browser.getVersion');
    assert.match(about.product,/\/153\.0\.8010\.12$/);
    const {targetId}=await command('Target.createTarget',{url});
    const {sessionId}=await command('Target.attachToTarget',{targetId,flatten:true});
    let rendered=false;
    for(let i=0;i<50 && !rendered;i++){
        const probe=await command('Runtime.evaluate',{expression:'document.title + String((document.querySelector("#root")?.childElementCount ?? 0) > 0)',returnByValue:true},sessionId);
        rendered=probe.result.value===title+'true';
        if(!rendered) await delay(25);
    }
    assert.ok(rendered,'inert document title did not become visible');
    const {processInfo}=await command('SystemInfo.getProcessInfo');
    const rendererPids=processInfo.filter(x=>x.type.toLowerCase()==='renderer').map(x=>x.id);
    assert.ok(rendererPids.length>=1 && rendererPids.length<=32);
    await record('ready.json',{pid:browser.pid,rendererPids});
    for(let i=0;i<240;i++){
        try {
            assert.equal(await readFile('/tmp/close','utf8'),'close\n'); break;
        } catch(error) {
            if(error.code!=='ENOENT'||i===239) throw error;
            await delay(25);
        }
    }
    // Browser.close may close the pipe before replying; direct child exit is authoritative.
    const sending=command('Browser.close').catch(()=>{});
    const result=await exit;
    assert.equal(result.code,0);
    assert.equal(result.signal,null);
    await record('exit.json',{pid:browser.pid,...result});
    await sending;
} catch(e) {
    browser.kill();
    throw e;
}
