import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import {verifyProductHostSources} from './memory-product-host-source';
import {hostPins,validateHostBinding} from './memory-product-host-ownership';
import {verifyNativeMainSources,transformNativeOwnedSource} from './memory-product-native-main-transform';
const root=path.resolve(import.meta.dirname,'../..');
const profile='release-1eacd58';
test('candidate observer binds explicit native identity',async()=>{
 const binding=await verifyProductHostSources(root,'native',undefined,profile);
 assert.equal(binding.protocol,3);
 assert.equal(binding.production,'1eacd58f9ac005b3ea4e6979acaca70b5dba3cda');
 await verifyNativeMainSources(root,undefined,profile);
 assert.throws(()=>validateHostBinding(binding,'native'),/source|identity|preimage|binding|field/i);
 assert.throws(()=>validateHostBinding(binding,'gateway',profile),/source|realm/);
 assert.notDeepEqual(hostPins('gateway',profile),hostPins('native',profile));
});
test('tampered bytes and wrong preimages remain blocked',async()=>{
 const read=async(name:string)=>name.endsWith('capture-export-owner.ts')?'altered':fs.readFile(name,'utf8');
 await assert.rejects(verifyNativeMainSources(root,read,profile),/capture-export-owner/);
 assert.throws(()=>transformNativeOwnedSource('bad','electron/main.ts',{},profile),/preimage/);
});

import { build } from 'esbuild';
import { nativeObserverBuildPlugin } from './memory-product-native-build-plugin';
test('candidate build bundles the real router observation and shutdown validator', async () => {
 const binding = await verifyProductHostSources(root, 'native', undefined, profile);
 const result = await build({absWorkingDir:root,entryPoints:['electron/main.ts'],
   bundle:true,platform:'node',external:['electron'],write:false,
   plugins:[nativeObserverBuildPlugin(root,binding,'ssh2',profile)]});
 const code = result.outputFiles[0].text;
 assert.match(code,/saveRetirement:.*nativeExportRouter, host/);
 assert.match(code,/Candidate Save retirement observation absent/);
 assert.match(code,/captureHostPromise = void 0;/);
 assert.match(code,/app\.on\("will-quit",/);
});
