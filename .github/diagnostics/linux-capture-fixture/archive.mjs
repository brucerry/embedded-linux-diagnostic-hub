import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {constants,lstat,open,realpath} from 'node:fs/promises';
import path from 'node:path';
import {collectOwnedProcess} from './collect.mjs';
import {bindFuseSnapshot} from './identity.mjs';
import {privateProfileFrame,validateEffectiveProfile} from './profile-binding.mjs';
const limit=512*1024*1024;
const mountExe=/^\/tmp\/\.mount_[A-Za-z0-9_-]{1,96}\/diagnostic-hub$/;
export async function immutableArchiveDigest(file,signal){
  assert.equal(await realpath(file),file);
  const fd=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const before=await fd.stat({bigint:true});
    assert(before.isFile()&&before.nlink===1n&&before.size>0n&&before.size<=BigInt(limit));
    const h=createHash('sha256');let bytes=0n;
    for await(const b of fd.createReadStream({autoClose:false})){
      signal?.throwIfAborted();bytes+=BigInt(b.length);assert(bytes<=before.size);h.update(b);
    }
    assert.equal(bytes,before.size);
    for(const after of [await fd.stat({bigint:true}),await lstat(file,{bigint:true})])
      for(const k of ['dev','ino','nlink','size','mtimeNs','ctimeNs'])assert.equal(after[k],before[k]);
    return h.digest('hex');
  }finally{await fd.close()}
}
export async function admitStockAppImage({launcher, observedMainPid, profile, expectedAsarSHA256, readEffectiveProfile, privateDirectory},signal){
  const effectiveStart=await readEffectiveProfile();
  const initial=await collectOwnedProcess(launcher,profile,signal,observedMainPid);
  assert(mountExe.test(initial.exe),'Observed main is not on an AppImage mount');
  const beforeRead=await privateProfileFrame(profile,process.getuid());
  validateEffectiveProfile({pid:observedMainPid,profile,sample:effectiveStart,argv:initial.argv,before:privateDirectory,after:beforeRead});
  const file=path.join(path.dirname(initial.exe),'resources','app.asar');
  const asarSHA256=await immutableArchiveDigest(file,signal);
  const exitCheck=await collectOwnedProcess(launcher,profile,signal,observedMainPid);
  const effectiveEnd=await readEffectiveProfile();
  const afterRead=await privateProfileFrame(profile,process.getuid());
  validateEffectiveProfile({pid:observedMainPid,profile,sample:effectiveEnd,argv:exitCheck.argv,before:privateDirectory,after:afterRead});
  return bindFuseSnapshot({...initial,effectiveStart,effectiveEnd,privateDirectory:afterRead,finalStat:exitCheck.finalStat,finalExe:exitCheck.exe,finalBootId:exitCheck.bootId,mountInfo:exitCheck.mountInfo,asarSHA256},
    {pid:observedMainPid,profile,uid:process.getuid(),bootId:initial.bootId,asarSHA256:expectedAsarSHA256,privateDirectory});
}
