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
const {webkit}=await import(pathToFileURL(path.join(work,'sdk/index.mjs')));
assert.equal(process.arch,'arm64');
assert.equal(process.platform,'darwin');
const root=path.join(work,'browser');
const webContent=realpathSync(path.join(root,'com.apple.WebKit.WebContent.xpc/Contents/MacOS/com.apple.WebKit.WebContent.Development'));
const framework=realpathSync(path.join(root,'WebKit.framework/Versions/A/WebKit'));
const image=realpathSync(path.join(root,'Playwright.app/Contents/MacOS/Playwright'));
const result={archiveSHA256:selected.archiveSHA256, recordSHA256:hash(selectedBytes), archive_unchanged:false, reload:false, page_ready:false,seatbelt:false,framework_mapping:false,normal_exit:false,exact_images_retired:false};
const observe=(mode,file,floor)=>spawnSync(path.join(work,'witness'),[mode,file,String(floor)],
  {encoding:'utf8',timeout:3000,maxBuffer:8192});
assert.equal(observe('absent',webContent,1).status,0);
assert.equal(observe('absent',image,1).status,0);
const floor=Math.floor(Date.now()/1000);
let owner,child,exit;
try {
  await new Promise((ok,bad)=>{app.once('error',bad);app.listen(0,'127.0.0.1',ok);});
  const url='http://127.0.0.1:'+app.address().port+prefix;
  owner=await webkit.launchServer({headless:true,executablePath:path.join(root,'pw_run.sh'),host:'127.0.0.1',timeout:12000,
    env:{PATH:'/usr/bin:/bin',TZ:'UTC',HOME:path.join(work,'home'),TMPDIR:path.join(work,'temp')}});
  child=owner.process();
  exit=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
  const browser=await webkit.connect(owner.wsEndpoint(),{timeout:5000});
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
  const observation=observe('unique',webContent,floor);
  const match=/^owned_exact_process_seatbelt_observed pid=([1-9][0-9]*) birth=[0-9]+\s*$/.exec(observation.stdout||'');
  if(observation.status===0 && match) {
    result.seatbelt=true;
    const vm=spawnSync('/usr/sbin/lsof',['-a','-p',match[1],'-d','txt','-Fn'],{encoding:'utf8',timeout:3500,maxBuffer:1048576});
    result.framework_mapping=vm.status===0 && vm.stdout.split('\n').includes('n'+framework);
    const again=observe('unique',webContent,floor);
    result.seatbelt=again.status===0 && again.stdout===observation.stdout;
  }
  await context.close();
  await browser.close();
} catch(err) {
  result.harness_error=err?.code?String(err.code):'run_failed';
} finally {
  if(owner) {
    try { await owner.close(); } catch {}
    if(exit) {
      const e=await Promise.race([exit,new Promise(ok=>setTimeout(()=>ok(null),4000))]);
      result.normal_exit=e?.code===0&&e.signal===null;
    }
  }
  for(let i=0; i<12; ++i) {
    if(observe('absent',webContent,1).status===0 && observe('absent',image,1).status===0) {
      result.exact_images_retired=true; break;
    }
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
