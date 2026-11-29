import assert from 'node:assert/strict';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,realpathSync} from 'node:fs';
import {firefox} from '/sdk/index.mjs';
import {createDocumentLedger} from './correlation.mjs';
import {readReloadDocument} from './reload-observer.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const selected=JSON.parse(readFileSync('/case/selected.json'));
assert.equal(selected.tag,'v0.6.0-hosted-diagnostic');
assert.equal(selected.releaseAcceptance,false);
assert.match(selected.archiveSHA256,/^[0-9a-f]{64}$/);
assert.match(selected.sourceCommit,/^[0-9a-f]{40}$/);
assert.equal(selected.files.length,16);
assert.equal(shaPackage(), 'bb965d8ecd6aa9ccbba806742b35849c35181ff420c17c7d9f1cf228f3bb29cb');
function shaPackage(){ return hash(readFileSync('/browser/firefox/firefox')); }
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
 owner=await firefox.launchServer({executablePath:'/browser/firefox/firefox',
   headless:true,timeout:10000});
 const child=owner.process();
 assert(['/browser/firefox/firefox','/browser/firefox/firefox-bin'].includes(realpathSync('/proc/'+child.pid+'/exe')));
 const argv=readFileSync('/proc/'+child.pid+'/cmdline','utf8').split('\0');
 assert.ok(!argv.some(a=>/^--?(?:no-sandbox|disable.*sandbox)/i.test(a)));
 assert(!Object.keys(process.env).some(name=>name.startsWith('MOZ_DISABLE_') && name.includes('SANDBOX')));
 let closing=false;
 exitPromise=new Promise(ok=>child.once('exit',(code,signal)=>{exited={code,signal,closing};ok();}));
 const browser=await firefox.connect(owner.wsEndpoint(),{timeout:4000});
 assert.equal(browser.version(),'155.0');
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
 const pids=readdirSync('/proc').filter(x=>/^[1-9]\d{0,8}$/.test(x));
 assert(pids.length<=128);
 const observed=new Map();
 for(const pid of pids){
   try{
     const args=readFileSync('/proc/'+pid+'/cmdline','utf8').split('\0');
     const s=readFileSync('/proc/'+pid+'/status','utf8');
     const parent=Number(/^PPid:\s*(\d+)$/m.exec(s)?.[1]);
     const comm=readFileSync('/proc/'+pid+'/comm','utf8').trim();
     const tab=(args.includes('tab') || ['Isolated Web Co','Web Content'].includes(comm));
     observed.set(Number(pid),{tab,parent,contentProc:args.includes('-contentproc'),
       seccomp:/^Seccomp:\s*2$/m.test(s),noNewPrivs:/^NoNewPrivs:\s*1$/m.test(s)});
   }catch(e){ if(!['ENOENT','ESRCH','EACCES'].includes(e.code))throw e; }
 }
 function ancestry(pid){
   const seen=new Set();
   for(let distance=0;distance<8;distance++){
      if(pid===child.pid) return distance;
      if(pid<=1 || seen.has(pid) || !observed.has(pid)) return 0;
      seen.add(pid); pid=observed.get(pid).parent;
   }
   return 0;
 }
 const renderers=[...observed].map(([pid,{parent,...record}])=>({...record,depth:ancestry(pid)})).filter(r=>r.depth>0);
 console.log(JSON.stringify({kind:'scoped-firefox-content-descendant',descendants:renderers}));
 assert(renderers.some(x=>x.tab && x.seccomp && x.noNewPrivs),'no live sandboxed content renderer observed');

 await context.close();closing=true;
 await owner.close();await exitPromise;
 assert.deepEqual(exited,{code:0,signal:null,closing:true});
 console.log(JSON.stringify({tag:'v0.6.0-hosted-diagnostic',selectedArchiveSHA256:selected.archiveSHA256,sourceCommit:selected.sourceCommit,activeStartupMembers:members.size,browser:browser.version(),readinessBeforeAndAfter:true,
    matchedDistinctHostDocuments:result.distinctNavigationRequests,directExit:exited,
    qualificationForV060:false}));
} finally {
 await new Promise((ok,bad)=>app.close(e=>e?bad(e):ok()));
}
