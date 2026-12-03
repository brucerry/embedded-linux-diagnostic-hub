import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { _electron, expect } from '@playwright/test';
import { inventoryMacPayload, macPayloadIdentity, sampleMacArchive } from '../scripts/lib/macos-payload-identity.mjs';

const KNOWN = {
    x64: '2e86681012a7155a8ae34ea8ed799e76d6acd2e5caa313e3d9545dd320b8051d',
    arm64: '0c6e0f5b902e5a528e4c771f845adb0fffa047e55cc781ec11ccf207a8b15682',
};

export async function runInstalledShutdown(target, descriptor, archivePath) {
    const source = process.env.HUB_PRODUCT_SHA, arch = process.env.HUB_MAC_ARCH;
    assert.equal(process.platform, 'darwin');
    assert.equal(process.arch, arch);
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
    const snapshot = realpathSync(process.env.HUB_DARWIN_OBSERVER);
    const verifier = realpathSync(process.env.HUB_DARWIN_ADMIT);
    const bundle = realpathSync(target);
    const executable = join(bundle,'Contents','MacOS','Diagnostic Hub');
    assert.equal(realpathSync(executable),executable);
    const before = await sampleMacArchive(archivePath);
    assert.equal(before.sha256,descriptor.sha256);
    const recheck = async () => {
        assert.deepEqual(await sampleMacArchive(archivePath),before);
        assert.deepEqual(macPayloadIdentity(await inventoryMacPayload(bundle)),descriptor.payloadIdentity);
    };
    await recheck();
    const scratch=mkdtempSync(join(realpathSync(process.env.RUNNER_TEMP),'hub-native-installed-launch-'));
    const profile=join(scratch,'profile');
    const time=()=>Math.floor(performance.now());
    const observe=()=>{
        const output=execFileSync(snapshot,[bundle],{encoding:'utf8',timeout:4000,maxBuffer:32768});
        const data=JSON.parse(output);
        assert.equal(data.enumerationComplete,true);
        assert.equal(data.ambiguousOwnedIdentity,false);
        return {...data,ms:time()};
    };
    const beforeLaunch=observe();
    assert.deepEqual(beforeLaunch.rows,[]);
    const env={...process.env};
    for (const name of ['ELECTRON_RUN_AS_NODE','NODE_OPTIONS','NODE_PATH','HUB_LAUNCH_TIMING']) delete env[name];
    const app=await _electron.launch({executablePath:executable,args:['--user-data-dir='+profile],cwd:scratch,env,timeout:45000});
    const child=app.process();
    let timer;
    try {
        assert.ok(Number.isInteger(child.pid)&&child.pid>0&&child.exitCode===null);
        const gone=new Promise(resolve=>child.once('close',(code,signal)=>resolve({code,signal,ms:time()})));
        const page=await app.firstWindow({timeout:20000});
        await page.waitForURL('app://bundle/index.html',{timeout:20000});
        await expect(page.getByRole('heading',{name:'Device overview',exact:true})).toBeVisible({timeout:10000});
        const identity=await app.evaluate(({app})=>({executable:process.execPath,arch:process.arch,
            version:app.getVersion(),packaged:app.isPackaged,profile:app.getPath('userData')}));
        assert.deepEqual(identity,{executable,arch,version:'0.6.0',packaged:true,profile});
        const whileOpen=observe();
        const roots=whileOpen.rows.filter(row=>row.pid===child.pid&&row.image===executable);
        assert.equal(roots.length,1);
        assert.ok(whileOpen.rows.some(row=>row.pid!==child.pid&&row.image.split('/').at(-1).includes(' Helper')));
        const now=await page.evaluate(async()=>{
            const {currentPath,currentVersion}=await window.diagnosticHub.readUpdateInfo();
            return {currentPath,currentVersion};
        });
        assert.deepEqual(now,{currentPath:bundle,currentVersion:'0.6.0'});
        await page.evaluate(()=>{setTimeout(()=>window.close(),100)});
        const expired=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Normal installed app quit not observed.')),15000)});
        const exit=await Promise.race([gone,expired]);
        assert.equal(exit.code,0);
        assert.equal(exit.signal,null);
        const postExit=[];
        for (let i=0;i<6;i++) { postExit.push(observe()); if(i<5) await sleep(440); }
        await recheck();
        const trusted={source,lanes:{[arch]:{archiveSHA256:before.sha256,executableSHA256:descriptor.payloadIdentity.executableSHA256,
            asarSHA256:descriptor.payloadIdentity.asarSHA256}}};
        const capture={source,arch,nativeArch:process.arch,bundle,scope:'disposable_hosted_macos',
            archiveSHA256:before.sha256,executableSHA256:descriptor.payloadIdentity.executableSHA256,
            asarSHA256:descriptor.payloadIdentity.asarSHA256,quitRequestedByApp:true,exitCode:exit.code,exitSignal:exit.signal,
            forceCleanupUsed:false,normalExitMs:exit.ms,beforeLaunch,whileOpen,postExit,
            app:{pid:child.pid,birthUsec:roots[0].birthUsec}};
        const pair=join(scratch,'shutdown-witness.json');
        writeFileSync(pair,JSON.stringify({trusted,capture}),{flag:'wx',mode:0o600});
        const proof=execFileSync('/usr/bin/python3',['-IB','-c',
            "import json,runpy,sys; d=json.load(open(sys.argv[2])); print(json.dumps(runpy.run_path(sys.argv[1])['admit'](d['trusted'],d['capture'])))",
            verifier,pair],{encoding:'utf8',timeout:4000,maxBuffer:4096});
        assert.equal(JSON.parse(proof).appShutdownWitness,true);
        const receipt={
            ...JSON.parse(proof),source,archiveSHA256:before.sha256,executableSHA256:capture.executableSHA256,
            asarSHA256:capture.asarSHA256,previousCandidateByteMatch:KNOWN[arch]===before.sha256,
            nativeInstallObserved:true,launchServices:false,notarized:false,gatekeeperQualified:false,releaseAcceptance:false,
            runId:process.env.GITHUB_RUN_ID,controller:process.env.HUB_TEST_CONTROLLER_SHA,
        };
        assert.match(receipt.runId,/^[0-9]{1,18}$/);
        assert.match(receipt.controller,/^[a-f0-9]{40}$/);
        if(process.env.HUB_DARWIN_RECEIPT)
            writeFileSync(process.env.HUB_DARWIN_RECEIPT,JSON.stringify(receipt),{flag:'wx',mode:0o600});
        console.log('::notice title=Installed macOS app and helpers retired::'+JSON.stringify(receipt));
    } finally {clearTimeout(timer);}
}
