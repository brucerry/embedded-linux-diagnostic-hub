import {pathToFileURL} from 'node:url';
import {writeFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {observeFrozenAutomationPage as page} from './page-observer.mjs';
import {observe as client} from './gateway-client-observer.mjs';
import {observe as ssh} from './ssh-observer.mjs';
const [d,h]=process.argv.slice(2);
process.env.HUB_PRODUCT_BUILD_OUT=d+'/dist-desktop';
const v=await import(pathToFileURL(h+'/node_modules/vite/dist/node/index.js'));
const conf=await v.loadConfigFromFile({command:'build',mode:'production',isSsrBuild:false,isPreview:false},h+'/tests/fixtures/memory-product.vite.mts',h);
assert.ok(conf);
console.log(conf.config.plugins.flat(Infinity).map(p=>p?.name));
const plugin=conf.config.plugins.flat(Infinity).find(p=>p?.name==='private-current-e9bb9bc-product-probes');
assert.equal(typeof plugin?.transform,'function');
const orig=plugin.transform, seen=new Set();
plugin.transform=function(s,id){
 const p=id.split('?')[0], out=page(s,p)??client(s,p)??ssh(s,p);
 if(out){seen.add(p.slice(h.length+1));return {code:out.code??out.contents,map:null};}
 return orig.call(this,s,id);
};
try{
 await v.build({...conf.config,root:h,configFile:false,mode:'production'});
 for(const file of ['index.html','memory-product-ledger.js','memory-product-viewer-transform.json']) assert.ok(existsSync(d+'/dist-desktop/'+file),file);
 assert.equal(seen.size,3);
 writeFileSync(d+'/desktop-preflight.json',JSON.stringify({buildOnly:true,runtimeEvidence:false,source:'84eaa2f27949c3964950bea0f371b512aab75d91',mode:'production',selected:[...seen].sort()},null,2)+'\n');
}catch(e){console.error(e);console.error('Seen', [...seen]);process.exitCode=1;}
