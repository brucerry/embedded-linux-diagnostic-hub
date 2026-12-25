// Source-only stock builder cache preflight. No top-level IO or network.
// Future same-job caller must have authenticated Node and admitted exact lock dependencies.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import nodeURL from 'node:url';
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
async function selectedModules(localAppData:string){
    assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');
    assert.equal(process.env.LOCALAPPDATA,localAppData);assert.equal(path.resolve(localAppData),localAppData);
    assert.equal(await realpath(localAppData),localAppData);
    // Exact caller-owned private positive environment; no cache/mirror/loader overrides.
    for(const name of Object.keys(process.env))assert.ok(!/^(NODE_OPTIONS|NODE_PATH|ELECTRON_|NPM_CONFIG_ELECTRON_|npm_config_electron_)/i.test(name));
    const cwd=await realpath(process.cwd());assert.equal(cwd,path.resolve(process.cwd()));
    const root=path.join(cwd,'node_modules');
    const builder=path.join(root,'app-builder-lib'),nested=path.join(builder,'node_modules','@electron','get');
    const anchor=path.join(builder,'out','util','electronGet.js'),entry=path.join(nested,'dist','cjs','index.js');
    for(const p of [builder,nested,entry])assert.equal(await realpath(p),p);
    const lock=await readJSON(path.join(cwd,'package-lock.json')),manifest=await readJSON(path.join(cwd,'package.json'));
    assert.equal(lock.lockfileVersion,3);
    const pinned=[
        ['node_modules/electron','44.5.1','sha512-lx7AYoFIiyvEvgvpyWO9kOC60xtNPpiPZAth6Fmg9NutzpCAMLwpUlaBY2EXfZyIgUdzEmLMj9KvK0Vrokl1yQ=='],
        ['node_modules/app-builder-lib/node_modules/@electron/get','3.1.0','sha512-F+nKc0xW+kVbBRhFzaMgPy3KwmuNTYX1fx6+FxxoSnNgwYX6LD7AKBTWkU0MQ6IBoe7dz069CNkR673sPAgkCQ=='],
        ['node_modules/app-builder-lib/node_modules/env-paths','2.2.1','sha512-+h1lkLKhZMTYjog1VEpJNG7NZJWcuc2DDk/qsqSTRRCOXiLjeQ1d1/udrUGhqMxUgAlwKNZ0cf2uqan5GLuS2A=='],
    ];
    for(const [rel,version,integrity] of pinned){assert.equal(lock.packages[rel].version,version);assert.equal(lock.packages[rel].integrity,integrity);assert.equal((await readJSON(path.join(cwd,rel,'package.json'))).version,version);}
    const builderLock=lock.packages['node_modules/app-builder-lib'];
    assert.equal(builderLock.version,'26.15.3');
    assert.equal(builderLock.resolved,'https://registry.npmjs.org/app-builder-lib/-/app-builder-lib-26.15.3.tgz');
    assert.equal(builderLock.integrity,'sha512-2VnyWkqsP5v5XbBhL3tD5Syx8iNPBYsoU7kY4S2fz7wg8Rj/nztWKCUzGKaFRTv0Xwf3/H058CR1Kvtd/3lRow==');
    assert.equal(builderLock.dependencies['@electron/get'],'^3.0.0');
    const builderPackage=JSON.parse(await readActualBuilderFile(path.join(builder,'package.json'),65536));
    assert.equal(builderPackage.name,'app-builder-lib');assert.equal(builderPackage.version,'26.15.3');
    assert.equal(builderPackage.dependencies['@electron/get'],'^3.0.0');
    // Actual lock-selected compiled builder source must exist and contain the
    // expected static getter import. createRequire itself does not prove that.
    const builderSource=await readActualBuilderFile(anchor,262144);
    assert.equal([...builderSource.matchAll(/\brequire\((["'])@electron\/get\1\)/g)].length,1);
    const resolver=createRequire(anchor);
    assert.equal(resolver.resolve('@electron/get'),entry);
    const map=await readJSON(path.join(root,'electron','checksums.json'));
    assert.equal(map[FILENAME],SHA);
    const options=windowsPortableOptions({manifest,lock,installed:await readJSON(path.join(root,'electron','package.json')),checksums:map},'directory');
    assert.deepEqual(options.config.electronDownload,{force:false,checksums:map});
    // Do not resolve top-level @electron/get5.1.0: builder owns nested 3.1.0.
    const {Cache}=resolver(path.join(nested,'dist','cjs','Cache.js'));
    const {getArtifactRemoteURL,getArtifactFileName}=resolver(path.join(nested,'dist','cjs','artifact-utils.js'));
    const get=resolver(entry);
    const artifact={version:'v'+VERSION,platform:'win32',arch:'x64',artifactName:'electron',force:false,checksums:map};
    assert.equal(getArtifactFileName(artifact),FILENAME);
    assert.equal(await getArtifactRemoteURL(artifact),URL);
    const parsed=nodeURL.parse(URL),{search,hash,pathname,...rest}=parsed;
    const expectedHash=sha(nodeURL.format({...rest,pathname:path.dirname(pathname||'electron')}));
    const expected=path.join(localAppData,'electron','Cache',expectedHash,FILENAME);
    const cache=new Cache();assert.equal(cache.getCachePath(URL,FILENAME),expected);
    return {expected,artifact,get,cache};
}
export async function resolveRegistryTimingElectronCache(localAppData:string){
    const {expected}=await selectedModules(localAppData);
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
