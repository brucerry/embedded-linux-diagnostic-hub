import assert from 'node:assert/strict';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {readFileSync,realpathSync} from 'node:fs';
import {chromium} from '/sdk/index.mjs';
import {createDocumentLedger} from './correlation.mjs';
import {readReloadDocument} from './reload-observer.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const selected=JSON.parse(readFileSync('/case/selected.json'));
assert.equal(selected.tag,'v0.6.0-hosted-diagnostic');
assert.equal(selected.releaseAcceptance,false);
assert.match(selected.archiveSHA256,/^[0-9a-f]{64}$/);
assert.match(selected.sourceCommit,/^[0-9a-f]{40}$/);
assert.equal(selected.files.length,16);
assert.equal(shaPackage(), 'ded93a9c9a53a1ae040f08124badcca95c938e9d5015ff340c3b5538c41bf39e');
function shaPackage(){ return hash(readFileSync('/browser/chrome-headless-shell')); }
const members=new Map(selected.files.map(row=>{
    const b=readFileSync('/case/members/'+row.path);
    assert.equal(b.length,row.bytes); assert.equal(hash(b),row.sha256);
    return [row.path,b];
}));
const mime={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml',ico:'image/x-icon',png:'image/png',json:'application/json'};
const doc=members.get('index.html');
const ledger=createDocumentLedger(hash(doc));
const app=http.createServer((req,res)=>{
    if(req.method!=='GET'||!req.url?.startsWith('/offline/nested/hub/')){res.writeHead(404).end();return;}
    const path=req.url.slice('/offline/nested/hub/'.length)||'index.html', raw=members.get(path);
    if(!raw){res.writeHead(404).end();return;}
    const delivery=path==='index.html'?ledger.issue({method:'GET',path,sha256:hash(raw)}):null;
    if(delivery)res.once('finish',delivery.finish);
    res.writeHead(200,{'Content-Type':mime[path.split('.').at(-1)]??'application/octet-stream',
      'Cache-Control':'no-store','Content-Length':raw.length,...(delivery?{'X-Hub-Document-Response':delivery.id}:{})}).end(raw);
});
let owner, exited, exitPromise;
try {
 await new Promise((ok,bad)=>{app.once('error',bad);app.listen(0,'127.0.0.1',ok);});
 const url='http://127.0.0.1:'+app.address().port+'/offline/nested/hub/';
 owner=await chromium.launchServer({executablePath:'/browser/chrome-headless-shell',
   chromiumSandbox:true, headless:true,timeout:6500});
 const child=owner.process();
 assert.equal(realpathSync('/proc/'+child.pid+'/exe'),'/browser/chrome-headless-shell');
 const argv=readFileSync('/proc/'+child.pid+'/cmdline','utf8').split('\0');
 assert.ok(!argv.some(a=>/^--(?:no-sandbox|disable-setuid-sandbox)(?:=|$)/.test(a)));
 let closing=false;
 exitPromise=new Promise(ok=>child.once('exit',(code,signal)=>{exited={code,signal,closing};ok();}));
 const browser=await chromium.connect(owner.wsEndpoint(),{timeout:4000});
 assert.equal(browser.version(),'153.0.8010.12');
 const context=await browser.newContext({serviceWorkers:'block',acceptDownloads:false});
 await context.routeWebSocket('**/*', ws=>ws.close({code:1008,reason:'Diagnostic startup only'}));
 await context.route('**/*',r=>{
   const q=r.request(), link=q.url();
   if(q.method()!=='GET'||!link.startsWith(url))return r.abort();
   const suffix=link.slice(url.length)||'index.html';
   return members.has(suffix)?r.continue():r.abort();
 });
 const page=await context.newPage(), errors=[];
 page.on('pageerror',()=>errors.push('pageerror'));
 const checkUI=async()=>{
  await page.getByRole('button',{name:'Connect target device',exact:true}).waitFor({timeout:5000});
  await page.getByRole('region',{name:'Device time',exact:true}).waitFor({timeout:5000});
 };
 page.on('download',()=>errors.push('unexpected-download'));
 const first=await page.goto(url,{waitUntil:'load',timeout:5000}); await checkUI();
 const result=await readReloadDocument(page,first,{url,documentBytes:doc.length,documentSHA256:hash(doc)},
    {readDocumentResponses:()=>ledger.read()});
 await checkUI();assert.deepEqual(errors,[]);
 await context.close();closing=true;
 await owner.close();await exitPromise;
 assert.deepEqual(exited,{code:0,signal:null,closing:true});
 console.log(JSON.stringify({tag:'v0.6.0-hosted-diagnostic',selectedArchiveSHA256:selected.archiveSHA256,sourceCommit:selected.sourceCommit,activeStartupMembers:members.size,browser:browser.version(),readinessBeforeAndAfter:true,
    matchedDistinctHostDocuments:result.distinctNavigationRequests,directExit:exited,
    qualificationForV060:false}));
} finally {
 await new Promise((ok,bad)=>app.close(e=>e?bad(e):ok()));
}
