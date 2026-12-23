/** One real owned, stock AppImage launch, named-byte replay only. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {constants} from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {_electron,expect} from '@playwright/test';
import {verifyPackagedSsh} from '../scripts/verify-shipping-ssh2.cjs';
import {readBoundedReceiptBytes} from '../scripts/lib/bounded-receipt-json.mjs';
import {pinAppImageNamedFile,appImageRuntimePrivateRoot,validateAppImageSelection,replayAppImageRuntimeProfile} from '../scripts/lib/appimage-runtime-replay.mjs';
let phase='inputs';
async function main(){
    assert.equal(process.platform,'linux');assert.equal(process.arch,'x64');
    assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
    assert.equal(process.env.GITHUB_REPOSITORY,'brucerry/embedded-linux-diagnostic-hub');
    assert.equal(process.env.GITHUB_REF,'refs/heads/ci/v060-appimage-runtime-replay-20261223');
    assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');assert.ok(process.getuid!()>0);
    const git=(...args:string[])=>execFileSync('git',args,{encoding:'utf8'}).trim();
    const sourceCommit=git('rev-parse','HEAD'),sourceTree=git('rev-parse','HEAD^{tree}');
    assert.equal(process.env.GITHUB_SHA,sourceCommit);
    assert.equal(git('rev-parse','HEAD^'),'25940ec4a53b9fc16b681b75ffb31ee156298476');
    const root=await appImageRuntimePrivateRoot(process.env.HUB_APPIMAGE_RUNTIME_SELECT!);
    const artifact=await fs.realpath(path.resolve('release/Diagnostic-Hub-linux-x64.AppImage'));
    assert.equal(artifact,path.resolve('release/Diagnostic-Hub-linux-x64.AppImage'));
    const archive=await pinAppImageNamedFile(artifact,path.basename(artifact),2*1024**3);
    const metadataNames=['Diagnostic-Hub-linux-x64.AppImage.sha256','linux-build-info.json'];
    const metadataPins=()=>Promise.all(metadataNames.map(name=>pinAppImageNamedFile(path.resolve('release',name),name,65536)));
    const metadata=await metadataPins();
    const side=await readBoundedReceiptBytes(path.resolve('release',metadataNames[0]),1024);
    const build=await readBoundedReceiptBytes(path.resolve('release',metadataNames[1]),65536);
    assert.equal(side.toString(),archive.sha256+'  '+archive.name+'\n');
    const info=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(build));
    assert.equal(info.version,'0.6.0');assert.equal(info.commit,sourceCommit);
    assert.equal(info.platform,'linux');assert.equal(info.arch,'x64');assert.equal(info.assets[archive.name],archive.sha256);
    assert.equal(info.validation,'unperformed: packaged loopback SSH; real-PC acceptance remains separate.');
    assert.deepEqual(await metadataPins(),metadata);
    const selectionFile=path.join(root,'static-selection.json');
    const raw=await readBoundedReceiptBytes(selectionFile,65536);
    const selection=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw));
    assert.equal(raw.toString(),JSON.stringify(selection)+'\n');
    const expected={version:'0.6.0',sourceCommit,sourceTree,runId:process.env.GITHUB_RUN_ID!,runAttempt:process.env.GITHUB_RUN_ATTEMPT!,archive,selection,metadata};
    validateAppImageSelection(selection,expected);
    const isolatedHome=path.join(root,'home'),isolatedConfig=path.join(root,'config'),profile=path.join(root,'profile');
    for(const dir of [isolatedHome,isolatedConfig,profile])await fs.mkdir(dir,{mode:0o700});
    const allow=new Set(['PATH','TMPDIR','DISPLAY','XAUTHORITY','USER','LOGNAME','LANG','LC_ALL']);
    const env=Object.fromEntries(Object.entries(process.env).filter((item):item is [string,string]=>allow.has(item[0])&&typeof item[1]==='string'));
    phase='launch';
    const app=await _electron.launch({executablePath:artifact,args:['--user-data-dir='+profile,'--disable-background-networking'],chromiumSandbox:true,
        env:{...env,HOME:isolatedHome,XDG_CONFIG_HOME:isolatedConfig,APPIMAGE_EXTRACT_AND_RUN:'1'},timeout:30000});
    const child=app.process();
    const exited=new Promise<{code:number|null,signal:string|null}>(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
    const closed=new Promise<{code:number|null,signal:string|null}>(resolve=>child.once('close',(code,signal)=>resolve({code,signal})));
    let owned=false,quitRequests=0;
    async function normalClose(){
        assert.ok(owned&&quitRequests===0);
        quitRequests++;
        const timer=new AbortController();
        try{
            const result=await Promise.race([(async()=>{
                await app.evaluate(({app})=>{setImmediate(()=>app.quit());});
                const [exit,close]=await Promise.all([exited,closed]);
                return {exit,close,quitRequests};
            })(),sleep(15000,undefined,{signal:timer.signal}).then(()=>{throw Error('normal close unavailable');})]);
            assert.deepEqual(result,{exit:{code:0,signal:null},close:{code:0,signal:null},quitRequests:1});
            return result;
        }finally{timer.abort();}
    }
    try{
        phase='owned-runtime';
        const live=await app.evaluate(({app})=>({packaged:app.isPackaged,version:app.getVersion(),pid:process.pid,ppid:process.ppid,
            profile:app.getPath('userData'),home:process.env.HOME,profileSwitch:app.commandLine.getSwitchValue('user-data-dir'),
            image:process.env.APPIMAGE,unsafeSandboxSwitch:app.commandLine.hasSwitch('no-sandbox'),unsafeSandboxEnvironment:Boolean(process.env.ELECTRON_DISABLE_SANDBOX),
            executable:process.execPath,asar:app.getAppPath(),electron:process.versions.electron,chrome:process.versions.chrome,node:process.versions.node,
            platform:process.platform,arch:process.arch}));
        assert.equal(live.packaged,true);assert.equal(live.version,expected.version);assert.equal(live.home,isolatedHome);
        assert.equal(live.profile,profile);assert.equal(await fs.realpath(profile),profile);assert.equal(live.profileSwitch,profile);
        assert.equal(live.unsafeSandboxSwitch,false);assert.equal(live.unsafeSandboxEnvironment,false);
        assert.ok(live.image&&path.isAbsolute(live.image));assert.equal(await fs.realpath(live.image),artifact);
        assert.ok(Number.isSafeInteger(child.pid)&&child.pid!>0&&(live.pid===child.pid||live.ppid===child.pid));
        assert.equal(await fs.realpath(live.executable),live.executable);assert.equal(await fs.realpath(live.asar),live.asar);
        assert.equal(path.basename(live.executable),'diagnostic-hub');
        assert.equal(live.asar,path.join(path.dirname(live.executable),'resources/app.asar'));
        const proc=async()=>{
            const dir='/proc/'+live.pid, before=await fs.lstat(dir,{bigint:true});
            assert.ok(before.isDirectory()&&before.uid===BigInt(process.getuid!()));
            const sample=async()=>{
                const fd=await fs.open(dir+'/stat',constants.O_RDONLY|constants.O_NOFOLLOW);
                try{
                    const b=Buffer.alloc(8193);let n=0;
                    for(;;){const {bytesRead}=await fd.read(b,n,b.length-n,null);n+=bytesRead;assert.ok(n<=8192);if(!bytesRead)break;}
                    const str=new TextDecoder('utf-8',{fatal:true}).decode(b.subarray(0,n));assert.ok(str.startsWith(live.pid+' ('));
                    const fields=str.slice(str.lastIndexOf(') ')+2).trim().split(/\s+/);
                    assert.ok(fields.length>=20&&!['Z','X','x'].includes(fields[0]));
                    assert.match(fields[19],/^[1-9][0-9]{0,19}$/);
                    return {ppid:Number(fields[1]),startTicks:fields[19]};
                }finally{await fd.close();}
            };
            const a=await sample();assert.equal(a.ppid,live.ppid);
            assert.equal(await fs.readlink(dir+'/exe'),live.executable);
            const b=await sample();assert.deepEqual(b,a);
            const after=await fs.lstat(dir,{bigint:true});assert.deepEqual([after.dev,after.ino,after.uid],[before.dev,before.ino,before.uid]);
            return {pid:live.pid,ppid:a.ppid,childPid:child.pid!,startTicks:a.startTicks,uid:process.getuid!(),exeMatched:true};
        };
        const ownedProcessBefore=await proc();owned=true;
        const page=await app.firstWindow({timeout:30000});await expect(page.getByRole('heading',{name:'Device overview'})).toBeVisible({timeout:30000});
        assert.equal(page.url(),'app://bundle/index.html');
        phase='named-bytes';
        const members=()=>Promise.all([['diagnostic-hub',live.executable],['resources/app.asar',live.asar]].map(([name,file])=>pinAppImageNamedFile(file,name,512*1024**2)));
        const membersBefore=await members();assert.deepEqual(membersBefore,selection.members);
        verifyPackagedSsh(live.asar);
        phase='loader-report';
        const loader=await app.evaluate(({app})=>{
            const m=process.getBuiltinModule('node:module');if(!m)throw Error('module observer unavailable');
            const root=app.getAppPath(),target=root+'/node_modules/ssh2/lib/index.js',req=m.createRequire(root+'/package.json'),found=req.resolve('ssh2'),entry=req.cache[found];
            return {ssh2Entry:found===target&&entry?.filename===target&&entry.loaded?'node_modules/ssh2/lib/index.js':null,
                optionalSshCacheAbsent:!Object.keys(req.cache).some(k=>k.includes('/node_modules/cpu-features/')||(k.includes('/node_modules/ssh2/')&&k.endsWith('.node')))};
        });
        assert.deepEqual(loader,{ssh2Entry:'node_modules/ssh2/lib/index.js',optionalSshCacheAbsent:true});
        const membersAfter=await members(),ownedProcessAfter=await proc();
        assert.deepEqual(membersAfter,membersBefore);assert.deepEqual(ownedProcessAfter,ownedProcessBefore);
        phase='normal-close';
        const close=await normalClose();
        phase='replay';
        assert.deepEqual(await pinAppImageNamedFile(artifact,archive.name,2*1024**3),archive);
        assert.deepEqual(await readBoundedReceiptBytes(selectionFile,65536),raw);
        assert.deepEqual(await metadataPins(),metadata);
        const runtime={platform:live.platform,arch:live.arch,version:live.version,electron:live.electron,node:live.node,chrome:live.chrome,packaged:live.packaged,
            sandboxSwitchAbsent:true,sandboxEnvironmentAbsent:true,imagePathMatched:true,profileMatched:true,...loader,packedSshPinsVerified:true};
        const p={schemaVersion:1,kind:'appimage-runtime-profile',version:expected.version,sourceCommit,sourceTree,runId:expected.runId,runAttempt:expected.runAttempt,
            archive,metadata,membersBefore,membersAfter,runtime,ownedProcessBefore,ownedProcessAfter,close};
        const file=path.join(root,'runtime-replay.json'),bytes=Buffer.from(JSON.stringify(p)+'\n');assert.ok(bytes.length<=65536);
        await fs.writeFile(file,bytes,{flag:'wx',mode:0o600});const retained=await readBoundedReceiptBytes(file,65536);assert.deepEqual(retained,bytes);
        const result=replayAppImageRuntimeProfile(JSON.parse(retained.toString()),expected);
        assert.equal(result.releaseAcceptance,false);assert.equal(result.tarInstalledRuntimeObserved,false);
        console.log('HUB_APPIMAGE_RUNTIME_CORRELATED releaseAcceptance=false');
    }catch(error){
        if(owned&&quitRequests===0)try{await normalClose();}catch{/* nonpass, no force or second quit */}
        throw error;
    }
}
void main().catch(()=>{console.error('HUB_APPIMAGE_RUNTIME_REFUSED phase='+phase);process.exitCode=1;});
