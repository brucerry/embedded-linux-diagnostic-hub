import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
const own=promisify(execFile);
export async function sampleOwnedRoles({app,page,identity,session}) {
 const anchor=await identity();
 const [pid,birth]=anchor.split(':').map(Number);
 const snapshot=()=>app.evaluate(({app,BrowserWindow})=>{
  const wins=BrowserWindow.getAllWindows(); if(wins.length!==1)throw Error('Expected one owned app window');
  return {main:process.pid, renderer:wins[0].webContents.getOSProcessId(), url:wins[0].webContents.getURL(), viewId:wins[0].webContents.id,
    roles:app.getAppMetrics().map(({pid,type})=>({pid,type})), mainMemory:process.memoryUsage()};
 });
 const proc=async()=>{
  const r=await own('/usr/bin/python3',['-B',fileURLToPath(new URL('./proc_sample.py',import.meta.url)),String(pid),String(birth)],{timeout:4000,maxBuffer:32768});
  assert.equal(r.stderr,'');
  const v=JSON.parse(r.stdout);assert.equal(v.scope,'app-descendants-only');
  return v.rows.map(x=>({pid:x.pid,start:x.startTicks,pss:x.memoryKiB.Pss,rss:x.memoryKiB.Rss}));
 };
 const started=performance.now();
 const first=await snapshot(), a=await proc();
 const alloc=await session.send('Runtime.getHeapUsage');
 const second=await snapshot(), b=await proc();
 const end=await snapshot();
 assert.equal(await identity(),anchor);
 for(const x of [first,second,end]){
  assert.equal(x.main,pid);assert.equal(x.url,page.url());
  assert.equal(x.renderer,first.renderer);assert.equal(x.viewId,first.viewId);
  const seal=v=>v.roles.map(r=>r.pid+':'+r.type).sort();
  assert.deepEqual(seal(x),seal(first));
 }
 const renderer=a.find(r=>r.pid===end.renderer);assert(renderer);
 const byPid=new Map(a.map(r=>[r.pid,r]));const roles=end.roles.map(x=>({pid:x.pid,kind:x.type}));
 assert(roles.every(r=>byPid.has(r.pid)));
 const receipt=join(a,roles,b,{pid,start:birth},renderer);
 const result=Object.create(null);
 for(const r of receipt){const x=result[r.role]??={pids:0,rssKiB:0,pssKiB:0};x.pids++;x.rssKiB+=r.rss;x.pssKiB+=r.pss;}
 assert(Number.isFinite(alloc.usedSize)&&alloc.usedSize>=0);
 return {privateIds:receipt.map(r=>[r.pid,r.start]),roles:result, main:{heapUsed:end.mainMemory.heapUsed,external:end.mainMemory.external,arrayBuffers:end.mainMemory.arrayBuffers},
  renderer:{heapUsed:alloc.usedSize,backingStorage:Number.isFinite(alloc.backingStorageSize)?alloc.backingStorageSize:null,
   external:null,arrayBuffers:null},observerMs:Math.round(performance.now()-started),qualified:false};
}

function join(rowsA, roles, rowsB, anchor, renderer) {
 const fail=(x)=>{throw Error(x)};
 const ok=(x,m)=>{if(!x)fail(m)};
 const rowMap=(rows)=>{
  ok(Array.isArray(rows)&&rows.length>0&&rows.length<=48,"scope");
  const map=new Map();
  for(const row of rows){
   ok(Number.isSafeInteger(row.pid)&&row.pid>1&&Number.isSafeInteger(row.start)&&row.start>0&&!map.has(row.pid),"identity");
   ok(Number.isSafeInteger(row.pss)&&row.pss>=0&&Number.isSafeInteger(row.rss)&&row.rss>=row.pss,"rss/pss");
   map.set(row.pid,row);
  }
  return map;
 };
 const a=rowMap(rowsA), b=rowMap(rowsB), labels=new Map();
 ok(a.size===b.size&&[...a].every(([p,x])=>b.get(p)?.start===x.start),"generation drift");
 ok(a.get(anchor.pid)?.start===anchor.start&&a.get(renderer.pid)?.start===renderer.start&&anchor.pid!==renderer.pid,"primary identity");
 ok(Array.isArray(roles)&&roles.length<=a.size,"owner coverage");
 for(const role of roles){
  ok(a.has(role.pid)&&!labels.has(role.pid)&&["Browser","Tab","GPU","Utility","Zygote","Crashpad","FUSE","Sandbox helper"].includes(role.kind),"missing or foreign role");
  labels.set(role.pid,role.kind);
 }
 ok(labels.get(anchor.pid)==="Browser"&&labels.get(renderer.pid)==="Tab","primary roles");
 ok([...labels.values()].filter(x=>x==="Browser").length===1,"duplicate primary");
 return [...b].map(([pid,x])=>({pid,start:x.start,role:labels.get(pid)??"UnattributedOS",rss:x.rss,pss:x.pss}));
}

