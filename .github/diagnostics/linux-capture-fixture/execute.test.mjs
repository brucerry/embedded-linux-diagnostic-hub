import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {test} from 'node:test';
import {packagedForceExit} from './execute.mjs';
import {bindOwnedAppMain} from './lineage.mjs';
const sha='a'.repeat(64);
async function own(t){
  const p=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});
  t.after(async()=>{if(p.exitCode===null&&p.signalCode===null){const ended=once(p,'exit');p.kill('SIGTERM');await ended;}});
  await once(p,'spawn');
  const x=await bindOwnedAppMain(p,p.pid);
  const subject={kind:'exact-fuse-process-admission',qualified:false,pid:p.pid,startTicks:x.mainStartTicks,asarSHA256:sha};
  return {root:process.env.HOME,launcher:p,subject,asarSHA256:sha,recheck:async()=>subject};
}
test('handoff only after fresh process admission and matching pin',async t=>{
  const a=await own(t);const x=await packagedForceExit(a, async req=>{
    assert.equal(req.target,a.launcher.pid);
    assert.equal(req.asarSHA256,sha);assert.equal(req.scope,'hosted-exact-hub-fixture'); assert.equal(req.targetTicks,req.launcherTicks);
    return {kind:'hosted-owned-pidfd-exited',requestedSignal:'SIGKILL',exitReady:true,qualified:false};
  });
  assert.equal(x.kind,'pidfd-exit');assert.equal(x.qualified,false);assert.equal(a.launcher.exitCode,null);
});
test('wrong pin or changed admitted artifact never starts helper',async t=>{
 const a=await own(t);let n=0;const run=async()=>{n++;};
 await assert.rejects(packagedForceExit({...a,asarSHA256:'b'.repeat(64)},run));
 await assert.rejects(packagedForceExit({...a,recheck:async()=>({...a.subject,startTicks:'1'})},run));
 assert.equal(n,0);
});
test('helper failure or incomplete receipt never becomes an exit witness',async t=>{
 const a=await own(t);
 await assert.rejects(packagedForceExit(a,async()=>{throw Error('force refused');}));
 await assert.rejects(packagedForceExit(a,async()=>({kind:'hosted-owned-pidfd-exited',exitReady:false})));
});
