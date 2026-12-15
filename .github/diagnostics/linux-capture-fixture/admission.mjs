import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {bindOwnedAppMain} from './lineage.mjs';
const digest=/^[a-f0-9]{64}$/;
const ownPid=n=>Number.isSafeInteger(n)&&n>1;
const boot=async()=>(await readFile('/proc/sys/kernel/random/boot_id','utf8')).trim();
export async function bindForcedWitness({launcher,subject,asarSHA256,recheck}){
  assert(typeof recheck==='function'&&digest.test(asarSHA256));
  assert(subject?.kind==='exact-fuse-process-admission'&&subject.qualified===false&&ownPid(subject.pid));
  assert.equal(subject.asarSHA256,asarSHA256);
  const beforeBoot=await boot();
  const before=await bindOwnedAppMain(launcher,subject.pid);
  assert.equal(before.mainStartTicks,subject.startTicks);
  const fresh=await recheck();
  for(const key of ['kind','qualified','pid','startTicks','asarSHA256'])assert.equal(fresh?.[key],subject[key],'Reloaded package admission changed');
  const after=await bindOwnedAppMain(launcher,subject.pid);
  assert.deepEqual(after,before);
  assert.equal(await boot(),beforeBoot);
  return Object.freeze({
    kind:'force-candidate-not-signalled',mainPid:after.mainPid,launcherPid:after.launcherPid,
    startTicks:after.mainStartTicks,bootId:beforeBoot,asarSHA256,qualified:false
  });
}
