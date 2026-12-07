import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const root=process.argv[2];
const home=await fs.readFile(path.join(root,'index.html'));
const prefix='/portable/v060/';
const server=http.createServer(async (req,res)=>{
try{
 const part=req.url.slice(prefix.length)||'index.html';
 if(req.method!=='GET'||!req.url.startsWith(prefix)||!/^([A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/.test(part)||part.includes('..')){res.writeHead(404).end();return;}
 const kind=part.endsWith('.js')?'text/javascript':part.endsWith('.css')?'text/css':part.endsWith('.html')?'text/html':'application/octet-stream';
 res.writeHead(200,{'Content-Type':kind});res.end(await fs.readFile(path.join(root,part)));
}catch{res.destroy();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+prefix;
let browser;
try{
 browser=await chromium.launch({headless:true,timeout:9000});
 const page=await browser.newPage();
 const pageErrors=[],external=[];
 page.on('pageerror',e=>pageErrors.push(e));
 page.on('request',r=>{if(!r.url().startsWith(url)&&!r.url().startsWith('data:')&&!r.url().startsWith('blob:'))external.push(r.url());});
 await page.route('**/*',async r=>{if(r.request().url().startsWith(url))await r.continue();else await r.abort();});
 const loaded=await page.goto(url,{waitUntil:'networkidle',timeout:10000});
 assert.ok(loaded?.status()===200 && (await loaded.body()).equals(home));
 await page.getByRole('button',{name:'Connect target device',exact:true}).waitFor({state:'visible',timeout:4000});
 await page.getByRole('region',{name:'Device time',exact:true}).waitFor({state:'visible',timeout:4000});
 assert.equal(pageErrors.length,0);assert.equal(external.length,0);
 console.log(JSON.stringify({loadedFromArchive:true,connectVisible:true,deviceTimeVisible:true,pageErrors:0,externalRequests:0,browser:browser.version()}));
 await page.close();
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
