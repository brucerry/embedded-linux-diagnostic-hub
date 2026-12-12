import {pathToFileURL} from 'node:url';
import {existsSync,realpathSync} from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {observeFrozenAutomationPage as page} from './page-observer.mjs';
import {observe as client} from './gateway-client-observer.mjs';
import {observe as ssh} from './ssh-observer.mjs';
const [out,h,cold]=process.argv.slice(2);
assert.ok(path.isAbsolute(out) && path.isAbsolute(h) && realpathSync(h)===h && ['0','1'].includes(cold));
process.env.HUB_PRODUCT_BUILD_OUT=out;
process.env.HUB_PRODUCT_AGGREGATE_COLD_START=cold;
const v=await import(pathToFileURL(h+'/node_modules/vite/dist/node/index.js'));
const conf=await v.loadConfigFromFile({command:'build',mode:'production',isSsrBuild:false,isPreview:false},h+'/tests/fixtures/memory-product.vite.mts',h);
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
 await v.build({...conf.config,root:h,configFile:false,mode:'production'});
 for(const file of ['index.html','memory-product-ledger.js','memory-product-viewer-transform.json']) assert.ok(existsSync(out+'/'+file),file);
 assert.equal(seen.size,3);
}catch(e){console.error(e);console.error('Seen', [...seen]);process.exitCode=1;}
