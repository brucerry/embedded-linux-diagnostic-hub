import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import path from 'node:path';
const hash=b=>createHash('sha256').update(b).digest('hex');
const expectedRaw=await readFile(new URL('./expected.json',import.meta.url));
assert.equal(hash(expectedRaw),'ee23b0f559386846bc9f40d1d12baec7b74e923f2882efaed7a96ac084a73fb6');
const {payload}=JSON.parse(expectedRaw);
const [source,out,engine]=process.argv.slice(2);
assert.ok(path.isAbsolute(source)&&path.isAbsolute(out));
async function enumerate(directory,prefix='') {
  const files=[];
  for(const entry of await readdir(directory,{withFileTypes:true})){
    const name=prefix+entry.name;
    if(entry.isDirectory()) files.push(...await enumerate(path.join(directory,entry.name),name+'/'));
    else {assert.ok(entry.isFile());files.push(name);}
  }
  return files;
}
assert.deepEqual((await enumerate(out)).sort(),Object.keys(payload).sort());
const bodies=new Map();
for(const [name,expected] of Object.entries(payload)){
  const data=await readFile(path.join(out,name));
  assert.equal(hash(data),expected,name);
  bodies.set(name,data);
}
if(!engine){console.log('exact payload preflight: 23/23');process.exit(0);}
assert.ok(['chromium','firefox','webkit'].includes(engine));
const { [engine]: launcher }=createRequire(path.join(source,'package.json'))('playwright');
const type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
const prefix='/nested/hub/';
const server=createServer((req,res)=>{
  const name=req.url?.startsWith(prefix)?req.url.slice(prefix.length):'';
  if(!bodies.has(name)){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':type[path.extname(name)]??'application/octet-stream'}).end(bodies.get(name));
});
await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
let browser;
try{
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await launcher.launch(engine==='chromium'?{headless:true,chromiumSandbox:true}:{headless:true});
  const context=await browser.newContext();
  await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.name));
  const response=await page.goto(origin+prefix+'index.html',{waitUntil:'load',timeout:15000});
  assert.equal(response?.status(),200);
  await page.getByRole('button',{name:'Overview',exact:true}).waitFor({state:'visible',timeout:10000});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({engine,version:browser.version(),exactPayload:23,overviewVisible:true,releaseQualified:false}));
}finally{
  try {await browser?.close();}finally{await new Promise(resolve=>server.close(resolve));}
}
