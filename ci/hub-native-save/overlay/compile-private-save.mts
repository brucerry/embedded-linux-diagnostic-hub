import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {resolve,relative} from 'node:path';
import assert from 'node:assert/strict';
import {verifyNativeMainSources, transformNativeOwnedSource} from './memory-product-native-main-transform.ts';
import {verifyProductHostSources} from './memory-product-host-source.ts';
import {nativeObserverBuildPlugin} from './memory-product-native-build-plugin.ts';
const profile='frozen-84eaa2f-compile' as const;
import {patchNativeSaveErrno} from './patch-native-save-errno.mjs';
const source=resolve(import.meta.dirname,'../..');
const out=resolve(source,'../output');
const binding=await verifyProductHostSources(source,'native',undefined,profile);
await verifyNativeMainSources(source,undefined,profile);
await assert.rejects(verifyNativeMainSources(source,undefined,'current-e9bb9bc'), /preimage changed/);
await assert.rejects(verifyNativeMainSources(source,async f=>(await readFile(resolve(source,f),'utf8'))+'\n',profile), /preimage changed/);
const originalMain=await readFile(resolve(source,'electron/main.ts'),'utf8');
const generated=transformNativeOwnedSource(originalMain,'electron/main.ts',binding,profile).observation;
assert.equal(generated.split(JSON.stringify(profile)).length-1,3);
assert.throws(()=>transformNativeOwnedSource(originalMain,'electron/main.ts',{...binding,protocol:2},profile), /source or realm/);
const privateSave={
 name:'private-native-save-errno',
 setup(builder:any){
  builder.onLoad({filter:/capture-store\.ts$/},async({path}:any)=>{
   if(relative(source,path)!=='electron/capture-store.ts')return;
   const original=await readFile(path,'utf8');
   return {loader:'ts',contents:patchNativeSaveErrno(original)};
  });
 }
};
await build({absWorkingDir:source,entryPoints:['electron/main.ts','electron/preload.ts'],
 bundle:true,platform:'node',target:'node22',format:'cjs',outdir:out,outExtension:{'.js':'.cjs'},
 external:['electron'],plugins:[privateSave,nativeObserverBuildPlugin(source,binding,'ssh2',profile)]});
await verifyNativeMainSources(source,undefined,profile);
