import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {writeFileSync,realpathSync,readFileSync} from 'node:fs';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {createDocumentLedger} from '../web-same-job/correlation.mjs';
import {readReloadDocument} from '../web-same-job/reload-observer.mjs';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const work=realpathSync(process.argv[2]);
const review=realpathSync(process.argv[3]);
const hash=x=>createHash('sha256').update(x).digest('hex');
const selectedBytes=readFileSync(path.join(review,'selected.json'));
const selected=JSON.parse(selectedBytes);
assert.equal(selected.kind,'mac_same_job_web_zip_review');
assert.equal(selected.releaseAcceptance,false);
assert.equal(selected.files.length,16);
const exactArchive=path.join(review,'candidate/release/Diagnostic-Hub-Web-0.6.0.zip');
assert.equal(hash(readFileSync(exactArchive)),selected.archiveSHA256);
const members=new Map(selected.files.map(row=>{
  const b=readFileSync(path.join(review,'members',row.path));
  assert.equal(b.length,row.bytes);assert.equal(hash(b),row.sha256);return [row.path,b];
}));
const doc=members.get('index.html');
const ledger=createDocumentLedger(hash(doc));
const prefix='/offline/nested/hub/';
const mime={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml',ico:'image/x-icon',png:'image/png'};
const app=http.createServer((req,res)=>{
  if(req.method!=='GET'||!req.url?.startsWith(prefix)){res.writeHead(404).end();return;}
  const name=req.url.slice(prefix.length)||'index.html', b=members.get(name);
  if(!b){res.writeHead(404).end();return;}
  const item=name==='index.html'?ledger.issue({method:'GET',path:name,sha256:hash(b)}):null;
  if(item)res.once('finish',item.finish);
  res.writeHead(200,{'Content-Type':mime[name.split('.').at(-1)],'Cache-Control':'no-store','Content-Length':b.length,
    ...(item?{'X-Hub-Document-Response':item.id}:{})}).end(b);
});
const {chromium}=await import(pathToFileURL(path.join(work,'sdk/index.mjs')));
assert.equal(process.arch,'arm64');
assert.equal(process.platform,'darwin');
const image=realpathSync(path.join(work,'chrome-in/chrome-headless-shell-mac-arm64/chrome-headless-shell'));
const witness=(mode,floor)=>spawnSync(path.join(work,'witness'),[String(mode),image,String(floor)],
    {encoding:'utf8',timeout:3000,maxBuffer:8192});
const result={archiveSHA256:selected.archiveSHA256,recordSHA256:hash(selectedBytes),
  archive_unchanged:false,reload:false,page_ready:false,renderer_sandbox:false,normal_exit:false,retired:false};
assert.equal(witness('absent',1).status,0);
const floor=Math.floor(Date.now()/1000);
let owner, exit;
try {
  await new Promise((ok,bad)=>{app.once('error',bad);app.listen(0,'127.0.0.1',ok);});
  const url='http://127.0.0.1:'+app.address().port+prefix;
  owner=await chromium.launchServer({chromiumSandbox:true,headless:true,executablePath:image,
    timeout:12000,host:'127.0.0.1',
    env:{PATH:'/usr/bin:/bin',TZ:'UTC',HOME:path.join(work,'home'),TMPDIR:path.join(work,'tmp')+'/'}});
  const child=owner.process();
  exit=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
  assert.ok(!child.spawnargs.some(p=>/^--(?:no-sandbox|disable.*sandbox)(?:=|$)/.test(p)));
  const browser=await chromium.connect(owner.wsEndpoint(),{timeout:5000});
  assert.equal(browser.version(),'153.0.8010.12');
  const context=await browser.newContext({serviceWorkers:'block',acceptDownloads:false});
  await context.route('**/*',route=>{
    const req=route.request(), link=req.url();
    if(req.method()!=='GET'||!link.startsWith(url))return route.abort();
    return members.has(link.slice(url.length)||'index.html')?route.continue():route.abort();
  });
  await context.routeWebSocket('**/*',route=>route.close({code:1008,reason:'Owned startup case only'}));
  const page=await context.newPage(), errors=[];
  page.on('pageerror',()=>errors.push('pageerror'));
  page.on('download',()=>errors.push('download'));
  const ready=async()=>{
    await page.getByRole('button',{name:'Connect target device',exact:true}).waitFor({timeout:5000});
    await page.getByRole('region',{name:'Device time',exact:true}).waitFor({timeout:5000});
  };
  const first=await page.goto(url,{waitUntil:'load',timeout:8000});
  await ready();
  result.page_ready=true;
  const reload=await readReloadDocument(page,first,{url,documentBytes:doc.length,documentSHA256:hash(doc)},
    {readDocumentResponses:()=>ledger.read()});
  await ready();
  assert.deepEqual(errors,[]);
  result.reload=reload.distinctNavigationRequests;
  const cdp=await browser.newBrowserCDPSession();
  const {processInfo}=await cdp.send('SystemInfo.getProcessInfo');
  assert.ok(processInfo.length<=128);
  const renderers=processInfo.filter(p=>p.type==='renderer'&&Number.isSafeInteger(p.id)&&p.id>1);
  assert.ok(renderers.length>0 && renderers.length<=8);
  result.renderer_sandbox=renderers.some(p=>witness(p.id,floor).status===0);
  await cdp.detach();
  await context.close();
  await browser.close();
} finally {
  if(owner) {
    try { await owner.close(); } catch {}
    if(exit) {
      const e=await Promise.race([exit,new Promise(ok=>setTimeout(()=>ok(null),4000))]);
      result.normal_exit=e?.code===0&&e.signal===null;
    }
  }
  for(let i=0; i<12; ++i) {
    if(witness('absent',1).status===0) {result.retired=true; break;}
    await new Promise(ok=>setTimeout(ok,125));
  }
  if(app.listening) {
    app.closeAllConnections();
    await new Promise(resolve=>app.close(resolve));
  }
  result.archive_unchanged=hash(readFileSync(exactArchive))===selected.archiveSHA256 &&
    hash(readFileSync(path.join(review,'selected.json')))===result.recordSHA256 &&
    hash(readFileSync(path.join(review,'web.zip.sha256')))===selected.checksumSHA256;
  writeFileSync(path.join(work,'result.json'),JSON.stringify(result)+'\n',{flag:'wx',mode:0o600});
}
