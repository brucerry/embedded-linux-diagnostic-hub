import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {build} from 'esbuild';
import {verifyNativeMainSources,transformNativeOwnedSource} from './memory-product-native-main-transform';
import {verifyProductHostSources} from './memory-product-host-source';
import {nativeObserverBuildPlugin} from './memory-product-native-build-plugin';
const source=path.resolve(import.meta.dirname,'../..');
const profile='frozen-84eaa2f-compile' as const;
await verifyNativeMainSources(source,undefined,profile);
const binding=await verifyProductHostSources(source,'native',undefined,profile);
const main=await fs.readFile(path.join(source,'electron/main.ts'),'utf8');
const output=transformNativeOwnedSource(main,'electron/main.ts',binding,profile).code;
assert.ok(output.includes('__memoryNativeQualification'));
assert.ok(output.includes('testOwnedExport'));
assert.ok(output.includes('HUB_TEST_OWNED_EXPORT'));
const result=await build({absWorkingDir:source,entryPoints:['electron/main.ts','electron/preload.ts'],
 bundle:true,platform:'node',target:'node22',format:'cjs',outdir:path.resolve(source,'../private-compile'),write:false,
 external:['electron'],plugins:[nativeObserverBuildPlugin(source,binding,'ssh2',profile)]});
assert.equal(result.outputFiles?.length,2);
console.log('Pinned prototype desktop bundles compile with unchanged native instrumentation contracts.');
