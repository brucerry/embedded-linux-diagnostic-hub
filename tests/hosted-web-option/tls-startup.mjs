import fs from 'node:fs/promises';
import https from 'node:https';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import {packedGateway,eventually} from './packaged-gateway-fixture.mjs';
import {tlsProxy} from './tls-proxy.mjs';
const [root,gatewayDirectory,tlsDirectory]=process.argv.slice(2);
assert.ok(root&&gatewayDirectory&&tlsDirectory);
const tls={key:await fs.readFile(path.join(tlsDirectory,'server.key')),cert:await fs.readFile(path.join(tlsDirectory,'server.pem'))};
const home=await fs.readFile(path.join(root,'index.html'));
const prefix='/portable/v060/';
const server=https.createServer(tls,async (req,res)=>{
try{
 const part=req.url.slice(prefix.length)||'index.html';
 if(req.method!=='GET'||!req.url.startsWith(prefix)||!/^([A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/.test(part)||part.includes('..')){res.writeHead(404).end();return;}
 const kind=part.endsWith('.js')?'text/javascript':part.endsWith('.css')?'text/css':part.endsWith('.html')?'text/html':'application/octet-stream';
 res.writeHead(200,{'Content-Type':kind});res.end(await fs.readFile(path.join(root,part)));
}catch{res.destroy();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='https://127.0.0.1:'+server.address().port+prefix;
const webOrigin=new URL(url).origin;
let browser,gateway,frontend;
const receipts=[];
const browserHome=home=>({...process.env,HOME:path.join(tlsDirectory,home),XDG_CONFIG_HOME:path.join(tlsDirectory,home,'.config'),XDG_DATA_HOME:path.join(tlsDirectory,home,'.local/share')});
try{
 gateway=await packedGateway(gatewayDirectory,webOrigin);
 frontend=tlsProxy(tls,gateway.port,webOrigin,receipts);
 await new Promise((resolve,reject)=>{frontend.once('error',reject);frontend.listen(0,'127.0.0.1',resolve);});
 const routedOrigin='https://127.0.0.1:'+frontend.address().port;
 let negative;
 try {
  negative=await chromium.launch({headless:true,timeout:9000,env:browserHome('untrusted')});
  const blank=await negative.newPage({ignoreHTTPSErrors:false});
  await assert.rejects(blank.goto(url,{timeout:8000}),/ERR_CERT_AUTHORITY_INVALID/);
 } finally {if(negative)await negative.close();}
 browser=await chromium.launch({headless:true,timeout:9000,env:browserHome('trusted')});
 const page=await browser.newPage({ignoreHTTPSErrors:false});
 const pageErrors=[],external=[];
 page.on('pageerror',e=>pageErrors.push(e));
 page.on('request',r=>{if(!r.url().startsWith(url)&&!r.url().startsWith(routedOrigin+'/')&&!r.url().startsWith('data:')&&!r.url().startsWith('blob:'))external.push(r.url());});
 const loaded=await page.goto(url,{waitUntil:'networkidle',timeout:10000});
 assert.ok(loaded?.status()===200 && (await loaded.body()).equals(home));
 assert.equal(await page.evaluate(()=>window.isSecureContext),true);
 await page.getByRole('button',{name:'Connect target device',exact:true}).waitFor({state:'visible',timeout:4000});
 await page.getByRole('region',{name:'Device time',exact:true}).waitFor({state:'visible',timeout:4000});
 if(gateway){
  await page.getByRole('button',{name:'Connect target device',exact:true}).click();
  const modal=page.getByRole('dialog');
  await modal.getByLabel('Gateway HTTPS address').fill(routedOrigin);
  await modal.getByLabel('Gateway access token').fill(gateway.token);
  await modal.getByLabel('Hostname or IP address').fill('127.0.0.1');
  await modal.getByLabel('Port',{exact:true}).fill(String(gateway.peerPort));
  await modal.getByLabel('SSH username').fill('fixture');
  await modal.getByLabel('Password',{exact:true}).fill(gateway.password);
  await modal.getByRole('button',{name:'Read fingerprint'}).click();
  await eventually(async()=>((await modal.locator('.fingerprint-panel code').textContent({timeout:800}).catch(()=>null))??'').trim()===gateway.pinned,9000);
  await modal.getByLabel('I verified this fingerprint with a trusted source.').check();
  await modal.getByRole('button',{name:'Connect via SSH'}).click();
  await modal.waitFor({state:'hidden',timeout:9000});
  await page.getByText('SSH SESSION',{exact:true}).waitFor({timeout:8000});
  await eventually(()=>gateway.counts().active===1&&gateway.counts().clockReads>=1,7000);
  assert.equal((await gateway.health()).activeSessions,1);
  await page.getByRole('button',{name:'Disconnect device',exact:true}).click();
  await eventually(async()=>gateway.counts().active===0&&(await gateway.health()).activeSessions===0,8000);
  await eventually(async()=>((await page.getByRole('region',{name:'Device time',exact:true}).textContent())??'').includes('SSH disconnected'),7000);
  for(const [method,endpoint,expectedStatus] of [['POST','/api/fingerprint',200],['POST','/api/sessions',201]])
     assert.ok(receipts.some(([m,p,status])=>m===method&&p===endpoint&&status===expectedStatus));
  assert.ok(receipts.some(([m,p,status])=>m==='OPTIONS'&&p==='/api/fingerprint'&&status===204));
  assert.ok(receipts.some(([m,p,status])=>m==='DELETE'&&p.startsWith('/api/sessions/')&&status===200));
  console.log(JSON.stringify({fixtureSsh:true,pinnedFingerprintMatched:true,clockRead:true,disconnected:true,
      appSessionsRemaining:0,peerSessionsRemaining:0,isolatedTlsVerified:true,productionTlsVerified:false,releaseAcceptance:false}));
 }
 assert.equal(pageErrors.length,0);assert.equal(external.length,0);
 console.log(JSON.stringify({loadedFromArchive:true,connectVisible:true,deviceTimeVisible:true,pageErrors:0,externalRequests:0,browser:browser.version()}));
 await page.close();
}finally{try{if(browser)await browser.close();}finally{try{if(frontend?.listening)await new Promise(resolve=>frontend.close(resolve));if(gateway)await gateway.stop();}finally{await new Promise(resolve=>server.close(resolve));}}}
