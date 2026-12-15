import assert from 'node:assert/strict';
import {ChildProcess} from 'node:child_process';
import {constants, lstat,open} from 'node:fs/promises';
import {frameStartTicks} from './identity.mjs';
const maxDepth=8;
const CAP=4096;
async function readProcLine(file){
  const fd=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{const b=Buffer.alloc(CAP+1);let n=0;while(n<b.length){const r=await fd.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}assert(n>0&&n<=CAP);return b.subarray(0,n).toString('utf8');}finally{await fd.close();}
}
async function lineageFrame(pid,expectedUid) {
  const root='/proc/'+pid, before=await lstat(root);
  assert(before.isDirectory()&&before.uid===expectedUid,'Process is not owned by the test UID');
  const stat=await readProcLine(root+'/stat');
  const start=frameStartTicks(stat,pid);
  const ppid=Number(stat.slice(stat.lastIndexOf(') ')+2).trim().split(/ +/)[1]);
  const after=await lstat(root);
  assert(before.ino===after.ino&&after.uid===expectedUid,'Process changed while collecting ancestry');
  assert(Number.isSafeInteger(ppid)&&ppid>=0&&ppid!==pid,'Invalid parent process');
  return {pid,ppid,start,ino:before.ino};
}
const validPid=n=>Number.isSafeInteger(n)&&n>1;
export async function bindOwnedAppMain(launcher,observedPid,signal){
  const uid=process.getuid?.(),root=launcher?.pid;
  assert(process.platform==='linux'&&uid>0&&launcher instanceof ChildProcess&&validPid(root)&&validPid(observedPid));
  const held=()=>launcher.exitCode===null&&launcher.signalCode===null;
  assert(held(),'Launcher already retired');
  signal?.throwIfAborted();
  const rootFrame=await lineageFrame(root,uid);
  const frames=[];
  const seen=new Set();
  let cursor=observedPid;
  while(cursor!==root) {
    signal?.throwIfAborted();
    assert(frames.length<maxDepth&&validPid(cursor)&&cursor!==process.pid&&!seen.has(cursor),'Main process is not a bounded descendant of the owned launcher');
    seen.add(cursor);
    const frame=await lineageFrame(cursor,uid);
    frames.push(frame);
    cursor=frame.ppid;
  }
  frames.push(rootFrame);
  for(const prior of frames)assert.deepEqual(await lineageFrame(prior.pid,uid),prior,'Process ancestry changed');
  assert(held(),'Launcher retired during admission');
  signal?.throwIfAborted();
  return Object.freeze({kind:'owned-app-main-lineage',launcherPid:root,mainPid:observedPid,mainStartTicks:frames[0].start,depth:frames.length-1,qualified:false});
}
