/** Exact held Windows stock two-process native observation, diagnostic only. */
import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, realpath, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';
import { parseStockLine, stockOwnedRow, assertStockEOF } from './fixtures/windows-stock-native-owned-protocol.mjs';

let phase='inputs';
let phaseFile:string|undefined;
function witness(tag:string,first=false){
    if(phaseFile)writeFileSync(phaseFile,tag+'\n',{flag:first?'wx':'a',encoding:'ascii'});
}
function setPhase(next:string){phase=next;failureWitness(next);}
function failureWitness(tag:string){try{witness(tag);}catch{/* diagnostic only; preserve original failure */}}
const hex=/^[a-f0-9]{64}$/;
const same=(a:string,b:string)=>a.toLowerCase()===b.toLowerCase();
type Closed={code:number|null;signal:NodeJS.Signals|null};
const sha=async(file:string)=>{
    const h=createHash('sha256');let bytes=0;
    for await(const chunk of createReadStream(file)){bytes+=chunk.length;assert.ok(bytes<=512*1024*1024);h.update(chunk);}
    assert.ok(bytes>0);return h.digest('hex');
};
async function bounded<T>(work:Promise<T>,ms:number) {
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{return await Promise.race([work,new Promise<never>((_r,reject)=>{timer=setTimeout(()=>reject(Error('Bounded ordinary observation expired.')),ms);})]);}
    finally{clearTimeout(timer);}
}
function closure(child:ChildProcessWithoutNullStreams | ReturnType<Awaited<ReturnType<typeof electron.launch>>['process']>) {
    const observed = new Promise<Closed>((resolve,reject)=>{
        child.once('error',reject);
        child.once('close',(code,signal)=>resolve({code,signal}));
    });
    // Keep early rejection handled until the retained owner reaches ordinary join.
    void observed.catch(()=>{});
    return observed;
}
function channel(child:ChildProcessWithoutNullStreams) {
    const read=child.stdout[Symbol.asyncIterator]();
    let pending='',bytes=0,stderrBytes=0;
    const diagnostic:Buffer[]=[];
    let stdinRefused=false;child.stdin.on('error',()=>{stdinRefused=true;});
    child.stderr.on('data',(chunk:Buffer)=>{stderrBytes+=chunk.length;if(stderrBytes<=2048)diagnostic.push(chunk);});
    async function line(){
        return bounded((async()=>{
            for(;;){
                const newline=pending.indexOf('\n');
                if(newline!==-1){
                    const result=pending.slice(0,newline).replace(/\r$/,'');
                    pending=pending.slice(newline+1);
                    assert.ok(result.length>0&&result.length<=2048&&/^[\x20-\x7e]+$/.test(result)&&!pending);
                    return result;
                }
                const next=await read.next();assert.equal(next.done,false);
                const chunk=Buffer.from(next.value);bytes+=chunk.length;
                assert.ok(bytes<=8192&&chunk.every(c=>c===10||c===13||(c>=32&&c<=126)));pending+=chunk.toString('ascii');
                assert.ok(pending.length<=2048);
            }
        })(),15000);
    }
    async function finish(){ assert.equal(pending,''); assertStockEOF(pending,await read.next()); }
    return {line,finish,send:(value:string)=>{assert.ok(value.length<96&&/^[\x20-\x7e]+$/.test(value));child.stdin.write(value+'\n');},
        end:()=>child.stdin.end(),stderrOkay:()=>stderrBytes===0&&!stdinRefused,pendingEmpty:()=>pending.length===0,
        finiteFailure:()=>{
            if(stderrBytes>2048)return 'native-output-cap';
            const m=/^HUB_WINDOWS_NATIVE_PROBE_FAIL=(stock-(self-image|self-session|parent|actor-owner|actor-handles|main-token|renderer-token|bound|wrong-instance|sample-command|sample|retired-command|retired)|self-token|target-token)(?: TOKEN_STAGE=([a-z-]+))?\r?\n?$/.exec(Buffer.concat(diagnostic).toString('utf8'));
            const tokenStages=new Set(['open','user-api','user-length','user-expected','user-sid-bounds','user-sid-parse','user-sid-match','elevation-api','elevation-length','elevation-value','elevation-type-api','elevation-type-length','elevation-type-value','integrity-api','integrity-length','integrity-sid-bounds','integrity-sid-parse','integrity-sid-match','renderer-restricted','groups-api','groups-length','groups-count','admin-sid-build','group-sid-bounds','admin-group-match']);
            if(!m)return 'native-unclassified';
            const isToken=m[1].endsWith('-token');
            if(isToken) return tokenStages.has(m[2])?'native-'+m[1]+' TOKEN_STAGE='+m[2]:'native-unclassified';
            return m[2]===undefined?'native-'+m[1]:'native-unclassified';
        }};
}
async function main(){
    const output=process.env.HUB_STAGED_IDENTITY,trace=process.env.HUB_TEST_STOCK_PHASE_FILE;
    assert.ok(output&&trace&&path.isAbsolute(trace)&&trace===path.join(path.dirname(output),'stock-held-phase.txt'));
    phaseFile=trace;
    try{witness('inputs',true);}catch{/* diagnostic witness unavailable; no evidence promotion */phaseFile=undefined;}
    const go=/^RUN_HUB_STOCK_MEMORY ([1-9][0-9]{0,18})\r\n$/.exec(readFileSync(0,'utf8'));
    assert.ok(go && BigInt(go[1])<=9223372036854775807n);
    assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');
    assert.equal(process.env.GITHUB_REPOSITORY,'brucerry/embedded-linux-diagnostic-hub');
    assert.equal(process.env.GITHUB_REF,'refs/heads/ci/v060-windows-stock-owned-phase-20261223');
    assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
    const git=/^[a-f0-9]{40}$/;
    assert.match(process.env.GITHUB_SHA??'',git);assert.match(process.env.HUB_TEST_SOURCE_TREE??'',git);
    assert.match(process.env.GITHUB_RUN_ID??'',/^[1-9][0-9]{0,31}$/);
    const own=process.env.HUB_TEST_NODE_IMAGE,ownSHA=process.env.HUB_TEST_NODE_SHA,helper=process.env.HUB_TEST_NATIVE_PROBE_IMAGE,helperSHA=process.env.HUB_TEST_NATIVE_PROBE_SHA256;
    const executable=process.env.HUB_TEST_EXECUTABLE,exeSHA=process.env.HUB_TEST_EXECUTABLE_SHA256,asarSHA=process.env.HUB_TEST_ASAR_SHA256;
    assert.ok(own&&ownSHA&&helper&&helperSHA&&executable&&exeSHA&&asarSHA&&output&&[ownSHA,helperSHA,exeSHA,asarSHA].every(x=>hex.test(x)));
    assert.ok(path.isAbsolute(output)&&path.isAbsolute(executable)&&path.isAbsolute(helper));
    assert.ok(same(await realpath(own),await realpath(process.execPath))&&same(await realpath(helper),helper)&&same(await realpath(executable),executable));
    assert.equal(await sha(process.execPath),ownSHA);assert.equal(await sha(helper),helperSHA);
    const asar=path.join(path.dirname(executable),'resources','app.asar');assert.ok(same(await realpath(asar),asar));
    assert.equal(await sha(executable),exeSHA);assert.equal(await sha(asar),asarSHA);
    const profile=await realpath(await mkdtemp(path.join(os.tmpdir(),'hub-owned-stock-')));
    const allow=new Set(['SYSTEMROOT','WINDIR','SYSTEMDRIVE','COMSPEC','PATH','TEMP','TMP','TMPDIR','USERPROFILE','LOCALAPPDATA','APPDATA','OS','HOMEDRIVE','HOMEPATH']);
    const env=Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>allow.has(entry[0].toUpperCase())&&entry[1]!==undefined));
    setPhase('stock-launch');
    const app=await electron.launch({executablePath:executable,args:['--user-data-dir='+profile],chromiumSandbox:true,env,timeout:30000});
    const child=app.process();const appClosed=closure(child);
    let ownerVerified=false, quitSubmitted=false, appRetired=false, helperChild:ChildProcessWithoutNullStreams|undefined,helperClosed:Promise<Closed>|undefined;
    let port:ReturnType<typeof channel>|undefined,rows:ReturnType<typeof stockOwnedRow>[]|undefined,failure:unknown;
    const quit=async()=>{
        assert.ok(ownerVerified&&!quitSubmitted);
        quitSubmitted=true;
        setPhase('stock-normal-quit');
        await app.evaluate(({app})=>{setTimeout(()=>app.quit(),100);});
        assert.deepEqual(await bounded(appClosed,15000),{code:0,signal:null});
        appRetired=true;
    };
    try {
        setPhase('stock-owner');
        const launch=await app.evaluate(({app})=>({pid:process.pid,exe:process.execPath,asar:app.getAppPath(),profile:app.getPath('userData'),packaged:app.isPackaged,
            profileSwitch:app.commandLine.getSwitchValue('user-data-dir'),noSandbox:app.commandLine.hasSwitch('no-sandbox')}));
        assert.equal(launch.pid,child.pid);assert.ok(launch.packaged && !launch.noSandbox && same(await realpath(launch.profile),profile)&&same(launch.profileSwitch,profile));
        assert.ok(same(await realpath(launch.exe),executable)&&same(await realpath(launch.asar),asar));
        ownerVerified=true;
        setPhase('stock-window');
        const page=await app.firstWindow();await page.waitForURL('app://bundle/index.html');
        await expect(page.getByRole('heading',{name:'Device overview'})).toBeVisible();
        const getRoles=()=>app.evaluate(({app,BrowserWindow})=>{
            const all=BrowserWindow.getAllWindows();if(all.length!==1||all[0].webContents.getURL()!=='app://bundle/index.html')throw Error('Expected exact single stock window.');
            const renderer=all[0].webContents.getOSProcessId();
            const metrics=app.getAppMetrics();
            const tabs=metrics.filter(x=>x.pid===renderer&&x.type==='Tab'&&x.sandboxed===true);
            const main=metrics.filter(x=>x.pid===process.pid&&x.type==='Browser');
            if(tabs.length!==1||main.length!==1)throw Error('Expected exact stock process metrics.');
            return {main:process.pid,renderer};
        });
        const ids=await getRoles();assert.equal(ids.main,child.pid);assert.notEqual(ids.renderer,ids.main);
        setPhase('stock-native-bind');
        helperChild=spawn(helper,['owned-stock',String(process.pid),String(ids.main),String(ids.renderer),go[1]],{windowsHide:true,stdio:['pipe','pipe','pipe']});
        helperClosed=closure(helperChild);port=channel(helperChild);
        const bound=parseStockLine(await port.line(),'bound',ids);assert.ok(bound);
        assert.deepEqual(await getRoles(),ids);
        setPhase('stock-native-wrong-instance');
        port.send('wrong '+String(BigInt(bound.main.created)+1n));parseStockLine(await port.line(),'wrong-instance',ids);
        setPhase('stock-managed');
        const managed=await app.evaluate(() => {const m=process.memoryUsage();return {probe:'electron-main-process-memoryUsage',usedSize:m.heapUsed,totalSize:m.heapTotal,externalBytes:m.external,arrayBuffersBytes:m.arrayBuffers};});
        const cdp=await page.context().newCDPSession(page);
        try{
            const renderer=await cdp.send('Runtime.getHeapUsage');assert.deepEqual(await getRoles(),ids);
            setPhase('stock-native-sample');
            port.send('sample '+bound.main.created+' '+bound.renderer.created);
            const sample=parseStockLine(await port.line(),'sample',{...ids,mainCreated:bound.main.created,rendererCreated:bound.renderer.created});assert.ok(sample);
            assert.deepEqual(await getRoles(),ids);
            rows=[stockOwnedRow(sample.main,managed,'main'),stockOwnedRow(sample.renderer,{...renderer,probe:'renderer-CDP-Runtime.getHeapUsage'},'window-renderer')];
        }finally{await cdp.detach();}
        await quit();
        setPhase('stock-retained-retirement');
        port.send('retired');parseStockLine(await port.line(),'retired',ids);port.end();
        const [nativeExit]=await bounded(Promise.all([helperClosed,port.finish()]),15000);
        assert.deepEqual(nativeExit,{code:0,signal:null});
        assert.ok(port.stderrOkay()&&port.pendingEmpty());
        setPhase('stock-artifact-recheck');
        assert.equal(await sha(helper),helperSHA);assert.equal(await sha(executable),exeSHA);assert.equal(await sha(asar),asarSHA);
        assert.ok(rows);
        setPhase('stock-receipt');
        await writeFile(output,JSON.stringify({kind:'windows-stock-held-two-process-memory-diagnostic',gcMode:'unforced',
            sourceCommit:process.env.GITHUB_SHA,sourceTree:process.env.HUB_TEST_SOURCE_TREE,runId:process.env.GITHUB_RUN_ID,runAttempt:process.env.GITHUB_RUN_ATTEMPT,
            exactScope:'stock-win-unpacked-EXE-ASAR-diagnostic',exeSHA,asarSHA,helperSHA,rows,
            termination:{rootNormalExit:true,mainAndWindowRendererRetired:true,rendererNormalExit:null,descendantRetirement:null,releaseAcceptance:false},
            releaseAcceptance:false})+'\n',{flag:'wx'});
        console.log('HUB_WINDOWS_STOCK_MEMORY=held-two-instances-unqualified');
    }catch(error){failure=error;}
    if(failure){
        const original=phase;
        failureWitness('failure-'+original);
        try{if(ownerVerified&&!quitSubmitted&&!appRetired){failureWitness('cleanup-app');await quit();}}catch{/* do not force or re-quit */}
        if(port&&helperClosed){
            failureWitness('cleanup-native');
            try{port.end();await bounded(helperClosed,15000);}catch{/* ordinary closure unverified */}
            console.error('HUB_WINDOWS_STOCK_HELD_NATIVE='+port.finiteFailure());
        }
        phase=original;failureWitness('failed-'+original);throw failure;
    }
}
void main().catch(()=>{failureWitness('failed-'+phase);process.exitCode=1;console.error('HUB_WINDOWS_STOCK_HELD_PHASE='+phase+' STATUS=nonpass');});
