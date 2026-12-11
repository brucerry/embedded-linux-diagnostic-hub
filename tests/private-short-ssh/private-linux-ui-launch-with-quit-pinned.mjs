import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {access,lstat,mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {requireQuitEvidence} from './linux-readback-quit-receipt.mjs';
const repo='/workspace/shared/recover-1717.IoRYHN/hub';
const app='/workspace/shared/hub-short-ssh-quit-app.vpdPmw';
const EXPECTED_COMPOSED_MANIFEST = 'd2aaef892910ad2bd03cc9961f60eb1d67d941a63abc824331e270f6f9032a0c';
const here=path.dirname(new URL(import.meta.url).pathname);
const require=createRequire(path.join(repo,'package.json'));
const hash=data=>createHash('sha256').update(data).digest('hex');
const receipt=await readFile(path.join(app,'build-only-receipt.json'));
assert.equal(JSON.parse(receipt).privateQuitReceipt, true, 'Requires a newly composed instrumented build');
assert.equal(hash(receipt),EXPECTED_COMPOSED_MANIFEST);
const {files}=JSON.parse(receipt);
assert.equal(Object.keys(files).length,208);
for(const [rel,expected] of Object.entries(files)){
    const p=path.join(app,rel);
    assert.ok(p.startsWith(app+path.sep));
    const stat=await lstat(p);
    assert.ok(stat.isFile()&&stat.size<10000000);
    assert.equal(hash(await readFile(p)),expected,rel);
}
const uiPath=path.join(repo,'tests/fixtures/memory-product-native-ssh-ui.ts');
const ui=await readFile(uiPath,'utf8');
assert.equal(hash(ui),'53428b1f5b45656dc29f577597fde0a0e7ec90b99ccecfe079a83ca1421be8d1');
const suffix=await readFile(path.join(here,'native-loss-ui-append.ts'),'utf8');
assert.equal(hash(suffix),'8210d6a2ca9914854164efbf9cb25faa68a9a41190b4368844841ee5f8a18279');
const {build}=require('esbuild');
const artifact=await build({entryPoints:[uiPath],platform:'node',format:'cjs',bundle:true,write:false,
    external:[require.resolve('@playwright/test')],plugins:[{name:'short-ssh-ui-only',setup(b){
        b.onResolve({filter:/^@playwright\/test$/},()=>({path:require.resolve('@playwright/test'),external:true}));
        b.onLoad({filter:/memory-product-native-ssh-ui\.ts$/},({path:file})=>{
            assert.equal(file,uiPath);
            const joined=suffix.replace("'./native-loss-runner.mjs'",JSON.stringify(path.join(here,'native-loss-runner.mjs')));
            return {contents:ui+'\n'+joined,loader:'ts',resolveDir:path.dirname(uiPath)};
        });
    }}]});
const checks={files:Object.keys(files).length,driverSha256:hash(artifact.outputFiles[0].contents),runtimeExecuted:false};
if(process.argv[2]==='--preflight-only'){console.log(JSON.stringify(checks));process.exit(0);}
assert.equal(process.argv[2],'--run');
assert.ok(process.platform==='linux'&&process.getuid()>0,'Need an unprivileged Linux test runner');
const exe=path.join(repo,'node_modules/electron/dist/electron');
await access(exe,constants.X_OK);
assert.ok(/^:[1-9][0-9]+$/.test(process.env.DISPLAY??''),'Private Xvfb display required');
const xauth=process.env.XAUTHORITY??'';
assert.ok(path.isAbsolute(xauth)&& xauth.startsWith('/tmp/'),'Private display authorization required');
const authStat=await lstat(xauth);
assert.ok(authStat.isFile() && authStat.uid===process.getuid() && (authStat.mode&0o077)===0);
const working=await mkdtemp('/tmp/owned-hub-short-ssh.');
const file=path.join(working,'driver.cjs');
let running,target;
try {
    const {writeFile}=await import('node:fs/promises');
    await writeFile(file,artifact.outputFiles[0].contents,{mode:0o600,flag:'wx'});
    const {exercisePrivateNativeSavedPrefix}=require(file);
    const {createPrivateUiTarget}=await import(pathToFileURL(path.join(here,'private-ui-target.ts')));
    target=await createPrivateUiTarget();
    const profile=path.join(working,'profile');
    for(const d of ['profile','xdg-config','xdg-cache','xdg-data'])await mkdir(path.join(working,d),{mode:0o700});
    const {_electron}=require('@playwright/test');
    running=await _electron.launch({executablePath:exe,chromiumSandbox:true,
        args:[app,'--user-data-dir='+profile],timeout:15000,
        env:{PATH:process.env.PATH,HOME:working,DISPLAY:process.env.DISPLAY,XAUTHORITY:xauth,
            XDG_CONFIG_HOME:path.join(working,'xdg-config'),XDG_CACHE_HOME:path.join(working,'xdg-cache'),
            XDG_DATA_HOME:path.join(working,'xdg-data')}});
    const page=await running.firstWindow({timeout:10000});
    await page.waitForFunction(()=>Boolean(window.memoryProduct),undefined,{timeout:10000});
    const safety=await running.evaluate(({BrowserWindow})=>{
        const preferences=BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
        return preferences.sandbox===true&&preferences.contextIsolation===true&&preferences.nodeIntegration===false;
    });
    assert.equal(safety,true);
    const result=await exercisePrivateNativeSavedPrefix(page,running,target);
    const child=running.process();
    await running.close();
    running=undefined;
    const quitEvidence=requireQuitEvidence(profile,child);
    await target.close(); target=undefined;
    console.log(JSON.stringify({...checks,runtimeExecuted:true,releaseQualified:false,result,quitEvidence}));
}finally{
    try{if(running)await running.close();}
    finally{try{if(target)await target.close();}finally{await rm(working,{recursive:true});}}
}
