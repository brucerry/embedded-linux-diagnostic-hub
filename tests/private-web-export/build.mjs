import {pathToFileURL} from 'node:url';
import {writeFileSync,existsSync,readFileSync,symlinkSync} from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import {observeFrozenAutomationPage as page} from './page-observer.mjs';
import {observe as client} from './gateway-client-observer.mjs';
import {observe as ssh} from './ssh-observer.mjs';
const [d,h]=process.argv.slice(2);
assert.ok(path.isAbsolute(d)&&path.isAbsolute(h));
const f=h+'/tests/fixtures';
let config=readFileSync(f+'/memory-product.vite.mts','utf8');
for(const [a,b] of new Map([
 ['../../vite.config.mts',h+'/vite.config.mts'],
 ['./memory-product-current-instrument',f+'/memory-product-current-instrument.ts'],
 ['./memory-product-export-build',import.meta.dirname+'/worker.mjs'],
 ['./memory-product-viewer-transform',f+'/memory-product-viewer-transform.ts'],
])){
 const needle="from '"+a+"'";
 assert.equal(config.split(needle).length,2);
 config=config.replace(needle,'from '+JSON.stringify(b));
}
config=config.replaceAll('import.meta.dirname',JSON.stringify(f));
writeFileSync(d+'/composed.mts',config,{flag:'wx'});
symlinkSync(h+'/node_modules',d+'/node_modules','dir');
process.env.HUB_PRODUCT_BUILD_OUT=d+'/dist';
const v=await import(pathToFileURL(h+'/node_modules/vite/dist/node/index.js'));
const conf=await v.loadConfigFromFile({command:'build',mode:'web',isSsrBuild:false,isPreview:false},d+'/composed.mts',h);
assert.ok(conf);
const plugin=conf.config.plugins.flat(Infinity).find(p=>p?.name==='private-current-e9bb9bc-product-probes');
assert.equal(typeof plugin?.transform,'function');
const orig=plugin.transform, seen=new Set();
plugin.transform=function(s,id){
 const p=id.split('?')[0], out=page(s,p)??client(s,p)??ssh(s,p);
 if(out){seen.add(p.slice(h.length+1));return {code:out.code??out.contents,map:null};}
 return orig.call(this,s,id);
};
try{
 await v.build({...conf.config,root:h,configFile:false,mode:'web'});
 for(const file of ['index.html','capture-download-sw.js','capture-download-frame.js','memory-product-ledger.js','memory-product-viewer-transform.json']) assert.ok(existsSync(d+'/dist/'+file),file);
 assert.equal(seen.size,3);
 writeFileSync(d+'/preflight.json',JSON.stringify({buildOnly:true,runtimeEvidence:false,source:'84eaa2f27949c3964950bea0f371b512aab75d91',mode:'web',selected:[...seen].sort()},null,2)+'\n');
}catch(e){console.error(e);console.error('Seen', [...seen]);process.exitCode=1;}
