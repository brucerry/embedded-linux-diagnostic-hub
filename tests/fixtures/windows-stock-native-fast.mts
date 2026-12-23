/** No-stock, direct native Windows memory capability precursor. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, realpathSync } from 'node:fs';
import { nativeProbeResult, nativeFailureMarker } from './windows-stock-native-fast-result.mjs';
let phase='preflight';
let tokenStage: string | undefined;
async function sha(file:string) {
    const h=createHash('sha256');let size=0;
    for await(const bytes of createReadStream(file)) {
        size+=bytes.length;assert.ok(size<=512*1024*1024);h.update(bytes);
    }
    assert.ok(size>0);return h.digest('hex');
}
async function probe(helper:string,digest:string,operation:'sample'|'retired',created='0') {
    assert.equal(await sha(helper),digest);
    const child=spawn(helper,[operation,String(process.pid),created],{windowsHide:true,stdio:['ignore','pipe','pipe']});
    const captured:Buffer[][]=[[],[]];
    let size=0,overflow=false,deadline=false;
    for(const [index,stream] of [child.stdout,child.stderr].entries()) stream.on('data',(bytes:Buffer)=>{
        size+=bytes.length;if(size>2048) overflow=true;else captured[index].push(bytes);
    });
    const timer=setTimeout(()=>{deadline=true;},15000);
    try {
        const closed=await new Promise<{code:number|null;signal:NodeJS.Signals|null}>((resolve,reject)=>{
            child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));
        });
        if(deadline) {phase='native-passive-deadline';assert.fail('Native passive deadline exceeded.');}
        if(overflow) {phase='native-output-cap';assert.fail('Native output bound exceeded.');}
        const stderr=Buffer.concat(captured[1]).toString('utf8');
        if(closed.code!==0||closed.signal!==null) {
            const failure=nativeFailureMarker(stderr);
            phase=failure.phase;tokenStage=failure.tokenStage;
            assert.fail('Native child refused.');
        }
        if(stderr.length!==0) {phase='native-stderr';assert.fail('Unexpected native stderr.');}
        assert.equal(await sha(helper),digest);
        return nativeProbeResult(operation,Buffer.concat(captured[0]).toString('utf8'),process.pid);
    } finally {clearTimeout(timer);}
}
async function main(){
    assert.equal(readFileSync(0,'utf8'),'RUN_HUB_STOCK_MEMORY\r\n');
    assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');
    assert.equal(process.env.GITHUB_REPOSITORY,'brucerry/embedded-linux-diagnostic-hub');
    assert.equal(process.env.GITHUB_REF,'refs/heads/ci/v060-windows-setup-message-precursor-20261223');
    assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
    assert.equal(process.argv.length,2);
    const own=process.env.HUB_TEST_NODE_IMAGE, ownDigest=process.env.HUB_TEST_NODE_SHA;
    const helper=process.env.HUB_TEST_NATIVE_PROBE_IMAGE,digest=process.env.HUB_TEST_NATIVE_PROBE_SHA256;
    assert.ok(own&&ownDigest&&helper&&digest&&/^[a-f0-9]{64}$/.test(ownDigest)&&/^[a-f0-9]{64}$/.test(digest));
    assert.equal(realpathSync.native(own).toLowerCase(),realpathSync.native(process.execPath).toLowerCase());
    assert.equal(await sha(process.execPath),ownDigest);
    assert.equal(realpathSync.native(helper).toLowerCase(),helper.toLowerCase());
    phase='dialog-precursor';
    const child=spawn(helper,['dialog-controller',String(process.pid),'0'],{windowsHide:true,shell:false,stdio:['ignore','pipe','pipe']});
    let stdout='',stderr='',overflow=false,expired=false;
    const collect=(index:number,chunk:Buffer)=>{
        if(stdout.length+stderr.length+chunk.length>2048){overflow=true;return;}
        if(index===0)stdout+=chunk.toString('utf8');else stderr+=chunk.toString('utf8');
    };
    child.stdout.on('data',(chunk:Buffer)=>collect(0,chunk));child.stderr.on('data',(chunk:Buffer)=>collect(1,chunk));
    const timer=setTimeout(()=>{expired=true;},15000);
    try{
        const closed=await new Promise<{code:number|null;signal:NodeJS.Signals|null}>((resolve,reject)=>{
            child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));
        });
        if(expired){phase='native-passive-deadline';assert.fail('Native diagnostic exceeded bound.');}
        assert.ok(!overflow);
        if(closed.code!==0||closed.signal!==null){
            const allowed=/^HUB_WINDOWS_NATIVE_PROBE_FAIL=(dialog-short|dialog-long|dialog-peer)\r?\n$/;
            const m=allowed.exec(stderr);if(m)phase='native-'+m[1];else{const f=nativeFailureMarker(stderr);phase=f.phase;tokenStage=f.tokenStage;}
            assert.fail('Controlled native peer refused.');
        }
        assert.equal(stderr,'');
        assert.match(stdout,/^HUB_SETUP_MESSAGE_PRECURSOR=one-second-nonreturn-ordinary-close ERROR=(timeout|zero-unconfirmed)\r?\nHUB_SETUP_MESSAGE_PRECURSOR=separate-returned-ordinary-close\r?\n$/);
        assert.equal(await sha(helper),digest);
        console.log(stdout.includes('ERROR=timeout')?'HUB_SETUP_MESSAGE_PRECURSOR=timeout-returned-ordinary-close':'HUB_SETUP_MESSAGE_PRECURSOR=zero-returned-ordinary-close');
        console.log('HUB_WINDOWS_STOCK_MEMORY=setup-message-precursor');
    }finally{clearTimeout(timer);}

}
void main().catch(()=>{
    process.exitCode=1;console.error('HUB_WINDOWS_STOCK_NATIVE_PHASE='+phase+' STATUS=nonpass'+(tokenStage?' TOKEN_STAGE='+tokenStage:''));
});
