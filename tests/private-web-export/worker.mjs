import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const rel='src/features/automation/capture/';
const fixture='tests/fixtures/memory-product-';
const pins={
 [rel+'capture-download-worker.ts']:'b7fb433407cb0107c74c1778229f2b6f94190971959ce092ebee5837402b3a65',
 [rel+'export-broker.ts']:'f1d87a8796ce219d4173b60d882de0e7c398ba996cc8a2d3e1d03e59a3c9ae63',
 [rel+'indexeddb-store.ts']:'c7e5c7c9b6caa52552b1e566bfdc67d9db5057d4d2385eba18a1ff819bd34fee',
 [rel+'indexeddb-console.ts']:'9d80bd2305f7427331a95c4783ce7f5c18a5c2e96e6b44f67e99b9f214e46450',
 [fixture+'export-build.ts']:'a72020b0499251c4c37266b374f938d2ea2e5b107d01719353ad368128d5beb6',
 [fixture+'worker-faults.ts']:'0ae20c2f3a6a8e962678419291310efc82488d50f4a5d502725f1f65c5caac06',
 [fixture+'worker-ledger.ts']:'41b5a297a24efcda5432e9ae221b3a27924d3b54d7594a75510c2ba2ebd215a4',
};
export function checked(root,p){
 const source=readFileSync(path.join(root,p),'utf8');
 if(createHash('sha256').update(source).digest('hex')!==pins[p]) throw Error('Exact worker observation source changed: '+p);
 return source;
}
export async function productExportWorker(root){
 for(const p of Object.keys(pins))checked(root,p);
 const historical=checked(root,fixture+'export-build.ts');
 const inspector=/const inspector = String\.raw`([\s\S]*?)`;/u.exec(historical)?.[1];
 if(!inspector)throw Error('Private inspector anchor missing');
 const {build}=await import(pathToFileURL(root+'/node_modules/esbuild/lib/main.js'));
 const entry=rel+'capture-download-worker.ts';
 const opening='IndexedDbCaptureStore.open().catch((error) => {';
 const typed='                    );\n                    return;\n                } else if (data.type === \'capture-export-prepare\')';
 const generic='                port.postMessage({ ok: true, value });';
 const error='                });\n            } finally {\n                port.close();';
 const from=[opening,typed,generic,error];
 const to=[opening.replace('.catch','.then(__memoryWorkerReadFault.wrap).catch'),typed.replace('                    return;', '                    __memoryReplyCounts.requestBound++;\n                    return;'),generic+'\n                __memoryReplyCounts.generic++;',error.replace('            } finally','                __memoryReplyCounts.error++;\n            } finally')];
 let s=checked(root,entry);
 for(const a of from) if(s.split(a).length!==2)throw Error('Frozen worker observer boundary changed');
 const out=from.reduce((s,a,i)=>s.replace(a,to[i]),s);
 if(to.reduce((s,a,i)=>s.replace(a,from[i]),out)!==s)throw Error('Worker transform not reversible');
 const imports='import {workerReadFault as __memoryWorkerReadFault,workerQuotaMessage as __memoryWorkerQuotaMessage} from '+JSON.stringify(root+'/'+fixture+'worker-faults.ts')+';\nimport {installProductWorkerLedger} from '+JSON.stringify(root+'/'+fixture+'worker-ledger.ts')+';\nconst __memoryWorkerLedger=installProductWorkerLedger();\nconst __memoryReplyCounts={requestBound:0,generic:0,error:0};\n';
 const result=await build({entryPoints:[root+'/'+entry],bundle:true,platform:'browser',format:'iife',target:'es2022',write:false,plugins:[{name:'pinned-frozen-worker',setup(build){
 build.onLoad({filter:/\.ts$/},({path:p})=>{const r=path.relative(root,p);if(r===entry)return {contents:imports+out+'\n'+inspector+'\n(globalThis as any).__memoryProductWorker.replyCounts=()=>({...__memoryReplyCounts});',loader:'ts',resolveDir:path.dirname(p)}; if(Object.hasOwn(pins,r))return {contents:checked(root,r),loader:'ts',resolveDir:path.dirname(p)};});
 }}]});
 return result.outputFiles[0].contents;
}
