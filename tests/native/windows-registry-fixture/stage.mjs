import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { constants,promises as fs,realpathSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { windowsPortableOptions } from '../../../scripts/package-windows-portable.mjs';
const env=process.env;
assert.equal(env.GITHUB_REF,'refs/heads/ci/v060-windows-registry-rollback-actual-pwsh-name-20261223');
assert.equal(env.GITHUB_REPOSITORY,'brucerry/embedded-linux-diagnostic-hub');
assert.equal(env.RUNNER_ENVIRONMENT,'github-hosted');assert.equal(env.GITHUB_RUN_ATTEMPT,'1');assert.equal(env.GITHUB_EVENT_NAME,'push');
assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');
assert.equal(process.version,'v24.22.0');assert.match(env.GITHUB_RUN_ID??'',/^[1-9][0-9]{0,20}$/);
assert.match(env.GITHUB_SHA??'',/^[a-f0-9]{40}$/);assert.equal(env.GITHUB_WORKFLOW_SHA,env.GITHUB_SHA);
const parent=path.join(env.GITHUB_WORKSPACE,'registry-rollback-actual-'+env.GITHUB_RUN_ID+'-1');
const cwd=path.join(parent,'source');assert.equal(process.cwd().toLowerCase(),cwd.toLowerCase());
assert.equal(realpathSync.native(cwd).toLowerCase(),cwd.toLowerCase());
assert.equal(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),env.GITHUB_SHA);
assert.equal(process.argv.length,3);const phase=process.argv[2];assert.ok(phase==='bundle'||phase==='package'||phase==='stage');
const require=createRequire(import.meta.url);assert.equal(require('electron/package.json').version,'44.5.1');
const helper=path.join(parent,'build','windows-setup-registry.exe');
const stat=await fs.lstat(helper);assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.nlink===1&&stat.size>=256&&stat.size<=1024*1024);
assert.equal(realpathSync.native(helper).toLowerCase(),helper.toLowerCase());
const bytes=await fs.readFile(helper);assert.equal(bytes.length,stat.size);
const hash=createHash('sha256').update(bytes).digest('hex');
const witness=path.join(parent,'build','registry-build-pin.txt');const main=path.join(cwd,'dist-electron','main.cjs');
if(phase==='bundle'){
 const baseline=await fs.lstat(main);assert.ok(baseline.isFile()&&!baseline.isSymbolicLink()&&baseline.nlink===1);
 await build({entryPoints:['electron/registry-rollback-proof-main.ts'],outfile:'dist-electron/main.cjs',bundle:true,platform:'node',
 format:'cjs',external:['electron','original-fs'],define:{HUB_DIAGNOSTIC_REGISTRY_PROOF:'true',
 HUB_DIAGNOSTIC_REGISTRY_SHA:JSON.stringify(hash),HUB_DIAGNOSTIC_SETUP_RUN:JSON.stringify(env.GITHUB_RUN_ID)},logLevel:'silent'});
 assert.ok((await fs.readFile(main)).includes(Buffer.from(hash,'ascii')));
 await fs.writeFile(witness,hash+'\n',{flag:'wx',mode:0o600});
}else if(phase==='package'){
 assert.equal(await fs.readFile(witness,'ascii'),hash+'\n');
 // No credentials, values, signer discovery, custom sign hook, or env-file load.
 assert.equal(env.GITHUB_ACTIONS,'true');assert.equal(env.CI,'true');
 assert.ok(!Object.keys(env).some(k=>/^(?:CSC(?:_|$)|WIN_CSC(?:_|$)|MAC_CSC(?:_|$)|SIGNTOOL(?:_|$)|AZURE_(?:CLIENT|TENANT|USERNAME|PASSWORD|FEDERATED|MANAGED_IDENTITY|ACCESS_TOKEN|SIGNING|TRUSTED_SIGNING)|ELECTRON_BUILDER_.*(?:SIGN|CSC|CERT))/i.test(k)));
 assert.ok(!(await fs.readdir(cwd)).some(n=>/^electron-builder(?:\.|$)/i.test(n)||(/^\.env(?:\.|$)/i.test(n)&&n!=='.env.gateway.example')));
 const readJSON=async file=>JSON.parse(await fs.readFile(file,'utf8'));
 const manifest=await readJSON(path.join(cwd,'package.json')),lock=await readJSON(path.join(cwd,'package-lock.json'));
 const appBuilder=path.join(cwd,'node_modules','app-builder-lib');
 const installedBuilder=await readJSON(path.join(appBuilder,'package.json'));
 const installedElectronBuilder=await readJSON(path.join(cwd,'node_modules','electron-builder','package.json'));
 for(const [name,installed,pinned] of [['app-builder-lib',installedBuilder,'sha512-2VnyWkqsP5v5XbBhL3tD5Syx8iNPBYsoU7kY4S2fz7wg8Rj/nztWKCUzGKaFRTv0Xwf3/H058CR1Kvtd/3lRow=='],['electron-builder',installedElectronBuilder,'sha512-a1KM5heqS3gQCZzizXEI8RjJy3QVogULPdeSknt76uLDpBIW/HDGsMg/XgP0riP6PI9COsRvFITKKGDqA8fJxA==']]){
   const selected=lock.packages['node_modules/'+name];
   assert.equal(installed.name,name);assert.equal(installed.version,'26.15.3');
   assert.equal(selected.version,'26.15.3');assert.equal(selected.resolved,'https://registry.npmjs.org/'+name+'/-/'+name+'-26.15.3.tgz');assert.equal(selected.integrity,pinned);
 }
 const winSource=await fs.readFile(path.join(appBuilder,'out','winPackager.js'));
 const scheme=await fs.readFile(path.join(appBuilder,'scheme.json'));
 const configSource=await fs.readFile(path.join(appBuilder,'out','util','config','config.js'));
 const loadSource=await fs.readFile(path.join(appBuilder,'out','util','config','load.js'));
 assert.equal(createHash('sha256').update(winSource).digest('hex'),'ac4ae48193db71cc50be3eeb6017d4e35f934637eac0ae7ef4e0c62fbd9db552');
 assert.equal(createHash('sha256').update(scheme).digest('hex'),'5d0f9887f93a5ec9994c0c0ee86fbeb59fe63042e30051a94f4b0ce2a0835f9f');
 assert.equal(createHash('sha256').update(configSource).digest('hex'),'d2edce3e690c3bee805a8431d8256770d4f8c6dd7a3ea88ee28303101c4fe79f');
 assert.equal(createHash('sha256').update(loadSource).digest('hex'),'e30df034da58442d06115c812cab2728a590ea172a7db1484e8801d9316e9bab');
 assert.equal(createRequire(path.join(appBuilder,'package.json'))('ci-info').isCI,true);
 const forbidden=/^(?:extends|forceCodeSigning|csc(?:Link|KeyPassword|Name)|winCsc.*|signtoolOptions|azureSignOptions|sign|signExecutable|signAndEditExecutable|signExts|signDlls?|signingHashAlgorithms|certificate(?:File|Password|Sha1|SubjectName)|publisherName)$/i;
 function configSafe(value){
  if(value&&typeof value==='object')for(const [k,v] of Object.entries(value)){
   assert.ok(!forbidden.test(k));configSafe(v);
  }
 }
 configSafe(manifest.build);
 const installed=await readJSON(path.join(cwd,'node_modules','electron','package.json'));
 const checksums=await readJSON(path.join(cwd,'node_modules','electron','checksums.json'));
 const options=windowsPortableOptions({manifest,lock,installed,checksums},'directory');
 // Pinned v26.15.3 WinPackager's signExecutable false retains resource edit,
 // returns before signing calls, and disables signing transforms. No signing
 // credentials or external config; no env-file import and no source mutation.
 const proof={...options,config:{...options.config,extends:null,forceCodeSigning:false,win:{signExecutable:false}}};
 assert.equal(proof.publish,'never');assert.equal(proof.dir,true);assert.deepEqual(proof.win,[]);
 assert.equal(proof.config.win.signExecutable,false);assert.equal(proof.config.forceCodeSigning,false);
 const {getConfig}=createRequire(path.join(appBuilder,'package.json'))('./out/util/config/config.js');
 const effective=await getConfig(cwd,null,structuredClone(proof.config));
 assert.equal(effective.win.signExecutable,false);assert.equal(effective.forceCodeSigning,false);
 assert.equal(effective.win.icon,manifest.build.win.icon);assert.equal(effective.win.artifactName,manifest.build.win.artifactName);
 assert.equal(effective.portable.requestExecutionLevel,manifest.build.portable.requestExecutionLevel);
 assert.deepEqual(effective.electronDownload,options.config.electronDownload);
 const {build:packageDir}=await import('electron-builder');
 await packageDir(proof);
}else{
 assert.equal(await fs.readFile(witness,'ascii'),hash+'\n');
 const root=path.join(cwd,'release','win-unpacked');const resources=path.join(root,'resources');
 assert.equal(realpathSync.native(resources).toLowerCase(),resources.toLowerCase());
 const asar=require('@electron/asar'),archive=path.join(resources,'app.asar');
 const appMain=asar.extractFile(archive,'dist-electron/main.cjs');assert.ok(appMain.equals(await fs.readFile(main)));
 assert.ok(appMain.includes(Buffer.from(hash,'ascii')));
 const pkg=JSON.parse(asar.extractFile(archive,'package.json').toString('utf8'));assert.equal(pkg.main,'dist-electron/main.cjs');assert.equal(pkg.version,'0.6.0');
 const exe=await fs.lstat(path.join(root,'Diagnostic Hub.exe'));assert.ok(exe.isFile()&&!exe.isSymbolicLink()&&exe.nlink===1);
 const destination=path.join(resources,'windows-setup-registry.exe');
 await fs.writeFile(destination,bytes,{flag:'wx',mode:constants.S_IRUSR|constants.S_IWUSR});
 assert.equal(realpathSync.native(destination).toLowerCase(),destination.toLowerCase());
 const copied=await fs.lstat(destination);assert.ok(copied.isFile()&&!copied.isSymbolicLink()&&copied.nlink===1&&copied.size===bytes.length);
 assert.ok((await fs.readFile(destination)).equals(bytes));
}
