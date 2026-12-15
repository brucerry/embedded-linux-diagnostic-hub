import assert from 'node:assert/strict';
import {constants, lstat, open, readlink, realpath} from 'node:fs/promises';
import {ChildProcess} from 'node:child_process';
import {frameStartTicks} from './identity.mjs';
import {bindOwnedAppMain} from './lineage.mjs';
import {shape} from './profile-shape.mjs';
import {preciseSmapsKb} from './smaps.mjs';
const readCap = async (file, cap) => {
  const fd=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{
    const b=Buffer.alloc(cap+1);
    let n=0;
    while(n<b.length){
      const part=await fd.read(b,n,b.length-n,null);
      if(!part.bytesRead)break;
      n+=part.bytesRead;
    }
    assert(n>0&&n<=cap,'Invalid proc frame size');
    return new TextDecoder('utf-8',{fatal:true}).decode(b.subarray(0,n));
  }finally{await fd.close()}
};

// This measures only the admitted app main, not the process tree or a soak.
export async function readAdmittedMainMemory(child, profile, admission, signal) {
  assert(admission?.kind==='exact-fuse-process-admission'&&admission.qualified===false);
  const collect=()=>collectOwnedProcess(child,profile,signal,admission.pid);
  const before=await collect();
  assert.equal(frameStartTicks(before.initialStat,admission.pid),admission.startTicks);
  const live=preciseSmapsKb(await readCap('/proc/'+admission.pid+'/smaps_rollup',16384));
  const after=await collect();
  assert.equal(frameStartTicks(after.finalStat,admission.pid),admission.startTicks);
  assert.equal(before.exe,after.exe);assert.equal(before.bootId,after.bootId);
  assert(live.Rss>0&&live.Pss>0);
  return live;
}

// Use only a process object launched by this supervisor. This checks a live
// identity frame, not an AppImage or its ASAR. No signal is sent here.
export async function collectOwnedProcess(child, profile, signal, observedPid=child?.pid) {
  const uid=process.getuid?.(),pid=observedPid;
  assert(process.platform==='linux'&&uid>0&&child instanceof ChildProcess&&Number.isSafeInteger(pid)&&pid>1);
  const available=()=>child.exitCode===null&&child.signalCode===null;
  assert(available(),'Owned process already exited');signal?.throwIfAborted();
  const lineage=await bindOwnedAppMain(child,pid,signal);
  const root='/proc/'+pid;
  const directory=await lstat(root);
  assert(directory.isDirectory()&&directory.uid===uid,'Owned proc directory does not match');
  const [bootId,initialStat,exe]=await Promise.all([readCap('/proc/sys/kernel/random/boot_id',64),readCap(root+'/stat',4096),readlink(root+'/exe')]);
  const ticks=frameStartTicks(initialStat,pid);
  assert.equal(ticks,lineage.mainStartTicks);
  const [args,mountInfo,profileReal]=await Promise.all([readCap(root+'/cmdline',16384),readCap(root+'/mountinfo',524288),realpath(profile)]);
  assert(profileReal===profile && args.endsWith('\0'),'Profile or process arguments unbound');
  const argv=args.slice(0,-1).split('\0');
  const profileShape=shape(argv,profile);
  if(profileShape!=='exact'&&profileShape!=='missing')process.stderr.write('HUB_PROFILE_ARG_SHAPE '+profileShape+'\n');
  assert(profileShape==='exact'||profileShape==='missing','Conflicting profile launch argument');
  const [finalBootId,finalStat,finalExe,finalDirectory]=await Promise.all([readCap('/proc/sys/kernel/random/boot_id',64),readCap(root+'/stat',4096),readlink(root+'/exe'),lstat(root)]);
  signal?.throwIfAborted();
  assert(available()&&bootId===finalBootId&&exe===finalExe&&ticks===frameStartTicks(finalStat,pid)&&directory.ino===finalDirectory.ino&&finalDirectory.uid===uid,'Owned process changed while reading');
  assert.deepEqual(await bindOwnedAppMain(child,pid,signal),lineage);
  return {pid,uid,bootId:bootId.trim(),finalBootId:finalBootId.trim(),exe,finalExe,argv,mountInfo,initialStat,finalStat,profileReal};
}
