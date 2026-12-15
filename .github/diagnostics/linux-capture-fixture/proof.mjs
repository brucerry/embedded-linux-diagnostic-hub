import assert from 'node:assert/strict';
const isDigest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const pid=n=>Number.isSafeInteger(n)&&n>1;
const int=n=>Number.isSafeInteger(n)&&n>=0;
const eq=(a,b,keys)=>{for(const k of keys)assert.equal(a[k],b[k],k+' mismatch')};
const who=['mainPid','launcherPid','launcherStartTicks','startTicks','bootId'];
function admitted(x,packageSHA,asarSHA) {
  assert(x?.kind==='force-candidate-not-signalled'&&x.qualified===false);
  assert(pid(x.mainPid)&&pid(x.launcherPid)&&typeof x.startTicks==='string'&&/^[1-9][0-9]*$/.test(x.startTicks));
  assert(typeof x.launcherStartTicks==='string'&&/^[1-9][0-9]*$/.test(x.launcherStartTicks));
  assert(typeof x.bootId==='string'&&/^[a-f0-9-]{36}$/.test(x.bootId));
  eq(x,{packageSHA,asarSHA256:asarSHA},['packageSHA','asarSHA256']);
}
// Accept comparable observations, not provenance. The host must independently
// mint live identity, pidfd, payload, and exit observations.
export function checkForcedRecovery(v, expected) {
  const {packageSHA,asarSHA,priorCaptureSHA}=expected;
  for(const p of [packageSHA,asarSHA,priorCaptureSHA])assert(isDigest(p));
  const {before,forced,reopen,retained,clean}=v;
  admitted(before,packageSHA,asarSHA);
  admitted(reopen,packageSHA,asarSHA);
  assert(forced?.kind==='pidfd-exit'&&forced.signal==='SIGKILL'&&forced.ready===true);
  eq(forced,before,who);
  assert.equal(reopen.bootId,before.bootId);
  assert(reopen.mainPid!==before.mainPid||reopen.startTicks!==before.startTicks,'Same process after reopen');
  assert(reopen.launcherPid!==before.launcherPid||reopen.launcherStartTicks!==before.launcherStartTicks,'No independent launcher witness');
  assert(retained?.kind==='recovered-raw-capture'&&retained.ok===true);
  eq(retained,reopen,who);
  assert.equal(retained.sha256,priorCaptureSHA);
  assert(clean?.kind==='clean-owned-exit'&&clean.code===0);
  eq(clean,reopen,who);
  let last=-1;
  for(const x of [before,forced,reopen,retained,clean]){assert(int(x.ms)&&x.ms>last,'Bad event order');last=x.ms;}
  return {scope:'forced-reopen-receipt-only',qualified:false};
}
