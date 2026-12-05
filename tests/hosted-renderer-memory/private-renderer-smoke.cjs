const {chromium}=require('playwright');
const assert=require('node:assert/strict'), http=require('node:http'), fs=require('node:fs'), path=require('node:path');
const root=path.resolve('private-observed-renderer');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.json':'application/json'};
const issued=new Set();
const server=http.createServer((req,res)=>{
 const relative=(new URL(req.url,'http://127.0.0.1')).pathname;
 const file=path.resolve(root,'.'+(relative==='/'?'/index.html':relative));
 if(req.method!=='GET'||!file.startsWith(root+'/')||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404).end();return;}
 issued.add(relative);
 res.setHeader('Content-Type',mime[path.extname(file)]??'application/octet-stream');fs.createReadStream(file).pipe(res);
});
(async()=>{
 let browser,context;
 await new Promise((ok,fail)=>server.listen({host:'127.0.0.1',port:0},ok).once('error',fail));
 const base='http://127.0.0.1:'+server.address().port;
 try{
   const response=await fetch(base);assert.equal(response.status,200);
   const html=await response.text();assert(html.includes('Content-Security-Policy'));
   const entry=html.match(/<script type="module"[^>]* src="([^"]+)"/)?.[1];
   assert(entry && entry.startsWith('/assets/'),'fixture HTML must address the server root');
   const entryResponse=await fetch(base+entry);
   assert.equal(entryResponse.status,200);assert.match(entryResponse.headers.get('content-type'),/^text\/javascript/);
   await entryResponse.arrayBuffer();
   const asset=fs.readdirSync(path.join(root,'assets')).find(p=>p.startsWith('AutomationPage-')&&p.endsWith('.js'));
   assert(asset);const chunk=await fetch(base+'/assets/'+asset);assert.equal(chunk.status,200);
   assert((await chunk.text()).includes('__hubPrivateCapturePanelCounts'));
   if(process.argv.includes('--http-only')){console.log(JSON.stringify({loopbackServed:true,exactObserverChunk:true,browserLaunched:false}));return;}
   browser=await chromium.launch({headless:true,timeout:12000,executablePath:process.env.HUB_TEST_CHROME,chromiumSandbox:true});
   context=await browser.newContext({serviceWorkers:'block'});let foreignRequests=0;
   await context.route('**/*',route=>{if(new URL(route.request().url()).origin===base)return route.continue();foreignRequests++;return route.abort();});
   const page=await context.newPage();page.setDefaultTimeout(7000);
   const pageErrors=[];page.on('pageerror',e=>pageErrors.push(e.message));
   await page.goto(base);
   await page.getByRole('button',{name:'Automation',exact:true}).click();
   await page.getByRole('navigation',{name:'Automation setup steps'}).waitFor();
   const counts=await page.evaluate(()=>globalThis.__hubPrivateCapturePanelCounts());
   assert.deepEqual(counts,{serial:0,ssh:0,console:0});assert.deepEqual(pageErrors,[]);
   console.log(JSON.stringify({actualAutomationPage:true,counts,foreignRequestsAborted:foreignRequests,noPageErrors:true}));
 }finally{try{await context?.close();await browser?.close();}finally{server.closeAllConnections();await new Promise(ok=>server.close(ok));}}
})().catch(e=>{console.error(e);process.exitCode=1;});
