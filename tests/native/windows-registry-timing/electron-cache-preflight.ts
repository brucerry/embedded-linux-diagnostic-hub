// Source-only stock builder cache preflight. No top-level IO or network.
// Future same-job caller must have authenticated Node and admitted exact lock dependencies.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { lstat, open, readFile, realpath } from 'node:fs/promises';
import type { BigIntStats } from 'node:fs';
import { windowsPortableOptions } from '../../../scripts/package-windows-portable.mjs';
const VERSION='44.5.1', FILENAME='electron-v44.5.1-win32-x64.zip';
const URL='https://github.com/electron/electron/releases/download/v44.5.1/'+FILENAME;
const SHA='9b382492dcfee91f8f9e92c91f7972550a1b95d2299cac72279dab33a600d7db';
const BYTES=157998329;
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
const readJSON=async(p:string)=>JSON.parse(await readFile(p,'utf8'));
function fileIdentity(s:BigIntStats){
    assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1n&&s.ino>0n&&s.dev>=0n&&s.size===BigInt(BYTES));
    return [s.dev,s.ino,s.mode,s.nlink,s.size,s.mtimeNs,s.ctimeNs];
}
async function exactArchive(p:string){
    assert.equal(await realpath(p),p);
    const before=fileIdentity(await lstat(p,{bigint:true}));
    const fd=await open(p,'r');
    try{
        assert.deepEqual(fileIdentity(await fd.stat({bigint:true})),before);
        const hash=createHash('sha256'),buf=Buffer.alloc(65536);let at=0;
        while(at<BYTES){const n=(await fd.read(buf,0,Math.min(buf.length,BYTES-at),at)).bytesRead;assert.ok(n>0);hash.update(buf.subarray(0,n));at+=n;}
        assert.equal((await fd.read(buf,0,1,at)).bytesRead,0);
        assert.equal(hash.digest('hex'),SHA);
        assert.deepEqual(fileIdentity(await fd.stat({bigint:true})),before);
        assert.deepEqual(fileIdentity(await lstat(p,{bigint:true})),before);
    }finally{await fd.close();}
}
function builderSourceIdentity(s:BigIntStats,cap:number){
    assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1n&&s.ino>0n&&s.dev>=0n&&s.size>0n&&s.size<=BigInt(cap));
    return [s.dev,s.ino,s.mode,s.nlink,s.size,s.mtimeNs,s.ctimeNs];
}
async function readActualBuilderFile(p:string,cap:number){
    assert.equal(await realpath(p),p);
    const before=builderSourceIdentity(await lstat(p,{bigint:true}),cap);
    const fd=await open(p,'r');
    try{
        const stat=await fd.stat({bigint:true});
        assert.deepEqual(builderSourceIdentity(stat,cap),before);
        const raw=Buffer.alloc(Number(stat.size));let at=0;
        while(at<raw.length){const n=(await fd.read(raw,at,raw.length-at,at)).bytesRead;assert.ok(n>0);at+=n;}
        assert.equal((await fd.read(Buffer.alloc(1),0,1,at)).bytesRead,0);
        assert.deepEqual(builderSourceIdentity(await fd.stat({bigint:true}),cap),before);
        assert.deepEqual(builderSourceIdentity(await lstat(p,{bigint:true}),cap),before);
        assert.equal(await realpath(p),p);
        const source=new TextDecoder('utf-8',{fatal:true}).decode(raw);
        assert.ok(Buffer.from(source,'utf8').equals(raw));
        return source;
    }finally{await fd.close();}
}
async function selectedModules(localAppData:string,reportPhase:(phase:string)=>void=()=>{}){
    reportPhase('runtime');
    assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');
    reportPhase('local-appdata');
    assert.equal(process.env.LOCALAPPDATA,localAppData);assert.equal(path.resolve(localAppData),localAppData);
    reportPhase('local-realpath');
    assert.equal(await realpath(localAppData),localAppData);
    // Exact caller-owned private positive environment; no cache/mirror/loader overrides.
    reportPhase('environment');
    for(const name of Object.keys(process.env))assert.ok(!/^(NODE_OPTIONS|NODE_PATH|ELECTRON_|NPM_CONFIG_ELECTRON_|npm_config_electron_)/i.test(name));
    reportPhase('cwd');
    const cwd=await realpath(process.cwd());assert.equal(cwd,path.resolve(process.cwd()));
    const root=path.join(cwd,'node_modules');
    const builder=path.join(root,'app-builder-lib'),nested=path.join(builder,'node_modules','@electron','get');
    const anchor=path.join(builder,'out','util','electronGet.js'),entry=path.join(nested,'dist','cjs','index.js');
    reportPhase('module-realpaths');
    for(const p of [builder,nested,entry])assert.equal(await realpath(p),p);
    reportPhase('lock-manifest-read');
    const lock=await readJSON(path.join(cwd,'package-lock.json')),manifest=await readJSON(path.join(cwd,'package.json'));
    reportPhase('lock-version');
    assert.equal(lock.lockfileVersion,3);
    const pinned=[
        ['node_modules/electron','44.5.1','sha512-lx7AYoFIiyvEvgvpyWO9kOC60xtNPpiPZAth6Fmg9NutzpCAMLwpUlaBY2EXfZyIgUdzEmLMj9KvK0Vrokl1yQ=='],
        ['node_modules/app-builder-lib/node_modules/@electron/get','3.1.0','sha512-F+nKc0xW+kVbBRhFzaMgPy3KwmuNTYX1fx6+FxxoSnNgwYX6LD7AKBTWkU0MQ6IBoe7dz069CNkR673sPAgkCQ=='],
        ['node_modules/app-builder-lib/node_modules/env-paths','2.2.1','sha512-+h1lkLKhZMTYjog1VEpJNG7NZJWcuc2DDk/qsqSTRRCOXiLjeQ1d1/udrUGhqMxUgAlwKNZ0cf2uqan5GLuS2A=='],
    ];
    for(const [i,[rel,version,integrity]] of pinned.entries()){
        const kind=['electron','getter','env-paths'][i];
        reportPhase('lock-'+kind+'-version');assert.equal(lock.packages[rel].version,version);
        reportPhase('lock-'+kind+'-integrity');assert.equal(lock.packages[rel].integrity,integrity);
        reportPhase('installed-'+kind+'-version');assert.equal((await readJSON(path.join(cwd,rel,'package.json'))).version,version);
    }
    const builderLock=lock.packages['node_modules/app-builder-lib'];
    reportPhase('builder-lock-version');
    assert.equal(builderLock.version,'26.15.3');
    reportPhase('builder-lock-resolved');
    assert.equal(builderLock.resolved,'https://registry.npmjs.org/app-builder-lib/-/app-builder-lib-26.15.3.tgz');
    reportPhase('builder-lock-integrity');
    assert.equal(builderLock.integrity,'sha512-2VnyWkqsP5v5XbBhL3tD5Syx8iNPBYsoU7kY4S2fz7wg8Rj/nztWKCUzGKaFRTv0Xwf3/H058CR1Kvtd/3lRow==');
    reportPhase('builder-lock-dependency');
    assert.equal(builderLock.dependencies['@electron/get'],'^3.0.0');
    reportPhase('builder-package-read');
    const builderPackage=JSON.parse(await readActualBuilderFile(path.join(builder,'package.json'),65536));
    reportPhase('builder-package-identity');
    assert.equal(builderPackage.name,'app-builder-lib');assert.equal(builderPackage.version,'26.15.3');
    reportPhase('builder-package-dependency');
    assert.equal(builderPackage.dependencies['@electron/get'],'^3.0.0');
    // Actual lock-selected compiled builder source must exist and contain the
    // expected static getter import. createRequire itself does not prove that.
    reportPhase('builder-source-read');
    const builderSource=await readActualBuilderFile(anchor,262144);
    // Exact upstream app-builder-lib 26.15.3 imports the runtime namespace
    // get AND the runtime ElectronDownloadCacheMode enum from the same getter.
    // Its CommonJS tsconfig emits two literal requires, not a single require.
    reportPhase('builder-source-import-count');
    assert.equal([...builderSource.matchAll(/\brequire\((["'])@electron\/get\1\)/g)].length,2);
    reportPhase('builder-source-import-bindings');
    const getterBindings=[...builderSource.matchAll(/^const ([A-Za-z_][A-Za-z0-9_]*) = require\((["'])@electron\/get\2\);[ \t]*\r?$/gm)].map(m=>m[1]);
    assert.equal(getterBindings.length,2);assert.equal(new Set(getterBindings).size,2);assert.ok(getterBindings.includes('get'));
    const enumBinding=getterBindings.find(name=>name!=='get');assert.ok(enumBinding);
    reportPhase('builder-source-import-uses');
    assert.ok(/\bget\.downloadArtifact\(/.test(builderSource));
    assert.ok(new RegExp('\\b'+enumBinding+'\\.ElectronDownloadCacheMode\\.ReadWrite\\b').test(builderSource));
    reportPhase('builder-resolver');
    const resolver=createRequire(anchor);
    reportPhase('nested-entry-resolve');
    assert.equal(resolver.resolve('@electron/get'),entry);
    reportPhase('vendor-map-read');
    const map=await readJSON(path.join(root,'electron','checksums.json'));
    reportPhase('vendor-map-digest');
    assert.equal(map[FILENAME],SHA);
    reportPhase('stock-options');
    const options=windowsPortableOptions({manifest,lock,installed:await readJSON(path.join(root,'electron','package.json')),checksums:map},'directory');
    reportPhase('stock-options-match');
    assert.deepEqual(options.config.electronDownload,{force:false,checksums:map});
    // Do not resolve top-level @electron/get5.1.0: builder owns nested 3.1.0.
    reportPhase('cache-module-load');
    const {Cache}=resolver(path.join(nested,'dist','cjs','Cache.js'));
    reportPhase('artifact-utils-load');
    const {getArtifactRemoteURL,getArtifactFileName}=resolver(path.join(nested,'dist','cjs','artifact-utils.js'));
    reportPhase('getter-load');
    const get=resolver(entry);
    const artifact={version:'v'+VERSION,platform:'win32',arch:'x64',artifactName:'electron',force:false,checksums:map};
    reportPhase('artifact-filename');
    assert.equal(getArtifactFileName(artifact),FILENAME);
    reportPhase('artifact-url');
    assert.equal(await getArtifactRemoteURL(artifact),URL);
    reportPhase('cache-url-format');
    // Exact fixed public URL: stock Cache strips the final pathname segment.
    // Avoid the application's legacy url.parse()/format; Node24 emits DEP0169
    // for application callers. Keep the independent exact parent hash and the
    // actual lock-selected stock Cache.getCachePath equality below.
    const parentURL='https://github.com/electron/electron/releases/download/v'+VERSION;
    assert.equal(URL,parentURL+'/'+FILENAME);
    const expectedHash=sha(parentURL);
    const expected=path.join(localAppData,'electron','Cache',expectedHash,FILENAME);
    reportPhase('stock-cache-path');
    const cache=new Cache();assert.equal(cache.getCachePath(URL,FILENAME),expected);
    return {expected,artifact,get,cache};
}
export async function resolveRegistryTimingElectronCache(localAppData:string,reportPhase:(phase:string)=>void=()=>{}){
    const {expected}=await selectedModules(localAppData,reportPhase);
    reportPhase('resolve-result');
    return Object.freeze({cachePath:expected,sha256:SHA,bytes:BYTES});
}
export async function verifyRegistryTimingElectronCache(localAppData:string,expectedPath:string){
    const {expected,artifact,get,cache}=await selectedModules(localAppData);
    assert.equal(expected,expectedPath);
    await exactArchive(expected);
    assert.equal(await cache.getPathForFileInCache(URL,FILENAME),expected);
    // Source-only cache admission: no external request permitted here. Actual
    // builder later uses the ordinary default route under identical environment
    // while caller retains this archive deny-write/delete. Do not substitute a
    // custom electronDist ZIP or claim observation of actual builder reads yet.
    let networkAttempt=false;
    const selected=await get.downloadArtifact({...artifact,downloader:{download:async()=>{networkAttempt=true;throw Error('electron-cache-refused');}}});
    assert.equal(networkAttempt,false);assert.equal(selected,expected);
    await exactArchive(expected);
    return Object.freeze({cachePath:expected,sha256:SHA,bytes:BYTES,nestedGetter:'3.1.0',cacheValidated:true,productRuntime:false});
}
