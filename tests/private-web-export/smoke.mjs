import assert from 'node:assert/strict';
import {readFile,readdir,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import path from 'node:path';
const [mode,root,source]=process.argv.slice(2);
assert.ok(['manifest','verify','run'].includes(mode)&&path.isAbsolute(root));
const hash=x=>createHash('sha256').update(x).digest('hex');
const worker='capture-download-sw.js';
const assets=new Map();
async function collect(dir,rel=''){
 for(const e of await readdir(dir,{withFileTypes:true})){
   const key=rel+e.name;
   assert.ok(/^[a-zA-Z0-9_.\/-]+$/.test(key));
   if(e.isDirectory()) await collect(path.join(dir,e.name),key+'/');
   else{
     assert.ok(e.isFile()&&assets.size<80);
     const f=path.join(dir,e.name);assert.ok((await stat(f)).size<3e6);
     assets.set(key,await readFile(f));
   }
 }
}
await collect(root);
for(const k of ['index.html',worker,'capture-download-frame.js','memory-product-ledger.js','memory-product-viewer-transform.json'])assert.ok(assets.has(k));
assert.equal(hash(assets.get(worker)),'a0a00597885a2f013d3f8329299e41647828f590d1e4baff64c19c03b305588b');
assert.ok(path.isAbsolute(source));
const viewerReceipt='memory-product-viewer-transform.json';
const viewer=JSON.parse(assets.get(viewerReceipt));
assert.equal(viewer.sourceRoot,source);
assert.equal(viewer.scope,'private-source-transform-only');
assert.ok(Array.isArray(viewer.graphs)&&viewer.graphs.length===3);
for(const g of viewer.graphs){
 assert.equal(g.configured,true);assert.equal(g.completed,true);assert.equal(g.failed,null);
 assert.equal(new Set(g.modules.map(m=>m.target)).size,g.modules.length);
 g.modules.sort((a,b)=>a.target.localeCompare(b.target,'en'));
}
viewer.sourceRoot='verified-exact-source-checkout';
const seen=Object.fromEntries([...assets.keys()].sort().map(k=>[k,hash(k===viewerReceipt?JSON.stringify(viewer):assets.get(k))]));
if(mode==='manifest'){console.log(JSON.stringify(seen,null,2));process.exit(0);}
const expected=JSON.parse(await readFile(new URL('./manifest.json',import.meta.url)));
assert.deepEqual(seen,expected);
if(mode==='verify'){console.log('Exact private build: '+assets.size+' files. Browser not started.');process.exit(0);}
assert.ok(path.isAbsolute(source));
const {chromium}=createRequire(path.join(source,'package.json'))('playwright');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json'};
const server=createServer((req,res)=>{
 const name=req.url==='/'?'index.html':req.url?.slice(1);
 if(req.method!=='GET'||!assets.has(name)){res.writeHead(404).end();return;}
 res.writeHead(200,{'Content-Type':types[path.extname(name)]??'application/octet-stream','Cache-Control':'no-store'}).end(assets.get(name));
});
await new Promise((r,j)=>server.once('error',j).listen(0,'127.0.0.1',r));
let browser;
try{
 const url='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,chromiumSandbox:true,timeout:12000});
 const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'allow'});
 try{
  const p=await context.newPage();p.setDefaultTimeout(10000);
  const errors=[],downloads=[];p.on('pageerror',e=>errors.push(e.name));p.on('download',d=>downloads.push(d));
  assert.equal((await p.goto(url+'/',{timeout:12000})).status(),200);
  await p.waitForFunction(()=>Boolean(window.memoryProduct));
  const fixture=await p.evaluate(()=>window.memoryProduct.createInspectionFixtureCapture(1));
  await p.getByRole('button',{name:'Automation',exact:true}).click();
  const flow=p.getByRole('region',{name:'Automation',exact:true});
  await flow.getByRole('navigation',{name:'Automation setup steps'}).getByRole('button',{name:/Connection/}).click();
  await flow.getByLabel('Automation transport',{exact:true}).selectOption('serial');
  const view=flow.locator('[aria-label="Stored Serial captures"]');
  await view.getByRole('button',{name:'Refresh stored results',exact:true}).click();
  await view.locator('tbody tr[data-capture-id="'+fixture.id+'"]').waitFor();
  await view.getByLabel('Export scope',{exact:true}).selectOption('all');
  await view.getByLabel('Export format',{exact:true}).selectOption('json');
  const click=view.getByRole('button',{name:'Download QA results',exact:true});
  const [file]=await Promise.all([p.waitForEvent('download',{timeout:15000}),click.click()]);
  assert.equal(await file.failure(),null);
  const where=await file.path(); assert.ok(where);
  const size=(await stat(where)).size;assert.ok(size>0&&size<100000);
  const result=JSON.parse(await readFile(where,'utf8'));
  assert.equal(result.schemaVersion,3);assert.equal(result.captures.length,1);
  const row=result.captures[0];assert.equal(row.capture.id,fixture.id);
  assert.equal(row.capture.header.command,'synthetic-storage-inspection-1');
  assert.equal(row.verifiedCommittedBytes,0);
  await p.waitForFunction(()=>{const s=window.memoryProduct.browserExports();return s.active===0&&s.rpc===0&&s.busyHelpers===0;});
  const w=context.serviceWorkers().find(w=>w.url()===url+'/'+worker);assert.ok(w,'Actual same-origin export worker unavailable');
  const snapshot=await w.evaluate(()=>globalThis.__memoryProductWorker.snapshot());
  assert.equal(snapshot.jobs.length,0);assert.ok(Object.values(snapshot.owners).every(n=>n===0));
  const replies=await w.evaluate(()=>globalThis.__memoryProductWorker.replyCounts());
  assert.equal(replies.requestBound,1);assert.ok(replies.generic>0);
  const closed=await w.evaluate(()=>globalThis.__memoryProductWorker.closeIdleStores());
  assert.ok(Object.values(closed.after.owners).every(n=>n===0));assert.equal(closed.after.connections.length,0);
  assert.deepEqual(errors,[]);assert.equal(downloads.length,1);
 }finally{await context.close();}
 console.log('Actual browser: one synthetic capture exported; worker stores closed and isolated context retired.');
}finally{
 if(browser)await browser.close(); server.closeAllConnections();await new Promise(r=>server.close(r));
}
