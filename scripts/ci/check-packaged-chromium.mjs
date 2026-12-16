import assert from 'node:assert/strict';
import {createServer as httpServer,request} from 'node:http';
import {createServer as httpsServer} from 'node:https';
import {once} from 'node:events';
import {spawn,execFileSync} from 'node:child_process';
import {readFileSync,lstatSync,realpathSync,mkdirSync} from 'node:fs';
import {resolve,sep,extname} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from '@playwright/test';
const [webRoot,gatewayRoot,ca,profileRoot,webZip]=process.argv.slice(2).map(x=>realpathSync(x));
assert.equal(process.argv.length,7);
const hash=b=>createHash('sha256').update(b).digest('hex');
const archived=new Map(['index.html','capture-download-frame.js','capture-download-sw.js'].map(name=>{
 const bytes=execFileSync('unzip',['-p',webZip,name],{maxBuffer:1024*1024,timeout:3500});
 assert.equal(Buffer.compare(bytes,readFileSync(resolve(webRoot,name))),0);
 return [name,bytes];
}));
const archiveSHA256=hash(readFileSync(webZip));
assert.equal(hash(readFileSync(resolve(gatewayRoot,'dist-gateway/main.cjs'))),'58c64a95fb9343d681e0aef423b9f2bcfa1cdf3a8949f3578dd466f2d11be06a');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2'};
const web=httpServer((q,r)=>{
 try{
  const p=new URL(q.url,'http://127.0.0.1').pathname;
  const file=resolve(webRoot,p==='/'?'index.html':'.'+p);
  if(q.method!=='GET'||!file.startsWith(webRoot+sep)||realpathSync(file)!==file||!lstatSync(file).isFile())throw Error('not found');
  r.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream','X-Content-Type-Options':'nosniff'}).end(readFileSync(file));
 }catch{r.writeHead(404).end();}
});
const spare=httpServer();
const listen=async s=>{s.listen(0,'127.0.0.1');await once(s,'listening');return s.address().port;};
const close=s=>new Promise(r=>s.close(r));
const origin='http://127.0.0.1:'+await listen(web);
const port=await listen(spare);await close(spare);
const token=randomBytes(32).toString('hex');
const child=spawn(process.execPath,['dist-gateway/main.cjs'],{cwd:gatewayRoot,env:{...process.env,
 HUB_GATEWAY_TOKEN:token,HUB_ALLOWED_ORIGINS:origin,HUB_TARGETS_JSON:JSON.stringify([{host:'127.0.0.1',port:9,fingerprint:'SHA256:'+Buffer.alloc(32,1).toString('base64').replace(/=+$/u,'')}]),
 HUB_GATEWAY_HOST:'127.0.0.1',HUB_GATEWAY_PORT:String(port)},stdio:['ignore','pipe','pipe']});
const ended=once(child,'exit');child.stderr.resume();let startup='';
child.stdout.on('data',b=>{startup=(startup+b.toString()).slice(-1500);});
const method=[];
const proxy=httpsServer({key:readFileSync(resolve(ca,'gateway.key')),cert:readFileSync(resolve(ca,'gateway.pem'))},(q,r)=>{
 if(q.url!=='/api/health'||!['GET','OPTIONS'].includes(q.method)){r.writeHead(404).end();return;}
 method.push(q.method);
 const o=request({hostname:'127.0.0.1',port,method:q.method,path:q.url,headers:q.headers,timeout:3000},up=>{r.writeHead(up.statusCode,up.headers);up.pipe(r);});
 o.on('error',()=>{if(!r.headersSent)r.writeHead(502);r.end();});
 o.on('timeout',()=>o.destroy());o.end();
});
try {
 for(let i=0;i<60&&!startup.includes('gateway listening on 127.0.0.1:'+port)&&child.exitCode===null;i++)await delay(50);
 assert.ok(startup.includes('gateway listening on 127.0.0.1:'+port));
 const gateway='https://127.0.0.1:'+await listen(proxy)+'/api/health';
 async function check(trusted){
  const home=resolve(profileRoot,trusted?'trusted':'unknown');mkdirSync(home,{mode:0o700});
  for(const db of ['.pki/nssdb','.local/share/pki/nssdb']){
   const n=resolve(home,db);mkdirSync(n,{mode:0o700,recursive:true});
   execFileSync('certutil',['-N','--empty-password','-d','sql:'+n]);
   if(trusted)execFileSync('certutil',['-A','-d','sql:'+n,'-n','Hub calculation fixture root','-t','C,,','-i',resolve(ca,'root.pem')]);
  }
  const browser=await chromium.launch({channel:'chromium',headless:true,chromiumSandbox:true,
   env:{...process.env,HOME:home,XDG_DATA_HOME:resolve(home,'.local/share'),XDG_CONFIG_HOME:resolve(home,'.config')}});
  try{
   const context=await browser.newContext({ignoreHTTPSErrors:false});
   const page=await context.newPage();const errors=[];
   page.on('pageerror',()=>errors.push(true));
   const document=await page.goto(origin,{timeout:12000,waitUntil:'domcontentloaded'});
   await page.getByText('NOT CONNECTED',{exact:true}).waitFor({timeout:4000});
   if(trusted){
    assert.equal(document.status(),200);
    assert.equal(Buffer.compare(await document.body(),archived.get('index.html')),0);
    for(const name of ['capture-download-frame.js','capture-download-sw.js']){
     const result=await page.evaluate(async path=>{
      const c=new AbortController(),timer=setTimeout(()=>c.abort(),3500);
      try{
       const resource=await fetch('/'+path,{signal:c.signal,redirect:'error',cache:'no-store'});
       const bytes=new Uint8Array(await resource.arrayBuffer());
       if(bytes.length>1024*1024)throw Error('response too large');
       return {status:resource.status,url:resource.url,bytes:Array.from(bytes)};
      }finally{clearTimeout(timer);}
     },name);
     assert.equal(result.url,origin+'/'+name);
     assert.equal(result.status,200);
     assert.equal(Buffer.compare(Buffer.from(result.bytes),archived.get(name)),0);
    }
   }
   const returned=await page.evaluate(async ({url,bearer})=>{
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),4000);
    try{const r=await fetch(url,{headers:{Authorization:'Bearer '+bearer},signal:ctrl.signal});return {status:r.status,body:await r.json()};}
    catch{return null;}finally{clearTimeout(timer);}
   },{url:gateway,bearer:token});
   assert.deepEqual(errors,[]);
   return returned;
  }finally{await browser.close();}
 }
 assert.equal(await check(false),null,'untrusted certificate unexpectedly passed');
 assert.deepEqual(method,[],'untrusted request reached TLS application');
 assert.deepEqual(await check(true),{status:200,body:{version:'0.6.0',activeSessions:0,connectionCancellation:true}});
 assert.deepEqual(method,['OPTIONS','GET']);
 console.log(JSON.stringify({scope:'actual packaged browser startup and TLS cross-origin health',expected:200,untrusted:'refused',probes:method,archiveSHA256,resources:[...archived.entries()].map(([path,b])=>({path,bytes:b.length,sha256:hash(b)})),ssh:'not contacted',releaseQualification:false}));
}finally{
 child.kill('SIGTERM');const timer=setTimeout(()=>child.kill('SIGKILL'),3000);
 try{assert.deepEqual(await ended,[0,null]);}
 finally{clearTimeout(timer);if(proxy.listening)await close(proxy);await close(web);}
}
