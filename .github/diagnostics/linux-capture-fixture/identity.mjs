import assert from 'node:assert/strict';
import path from 'node:path';
import {validateEffectiveProfile} from './profile-binding.mjs';
const pidPattern=/^[1-9][0-9]*$/;
const digest=/^[0-9a-f]{64}$/;
const exactFile = /^\/tmp\/\.mount_[A-Za-z0-9_-]{1,96}\/diagnostic-hub$/;
export function frameStartTicks(stat,pid) {
  const start=stat.indexOf(' ('), stop=stat.lastIndexOf(') ');
  assert(start>0&&stop>start&&stat.slice(0,start)===String(pid));
  const fields=stat.slice(stop+2).trim().split(/ +/);
  assert(fields.length>=20&&/^[A-Z]$/.test(fields[0])&&pidPattern.test(fields[19]));
  assert(!['Z','X','T'].includes(fields[0]),'Unavailable or suspended process');
  return fields[19];
}
export function bindFuseSnapshot(sample,expected) {
  assert(Number.isSafeInteger(expected.pid)&&expected.pid>1);
  assert(typeof expected.bootId==='string'&&/^[a-f0-9-]{36}$/.test(expected.bootId));
  assert(expected.bootId===sample.bootId&&expected.bootId===sample.finalBootId);
  assert(typeof expected.profile==='string'&&expected.profile.startsWith('/')&&path.normalize(expected.profile)===expected.profile);
  assert.equal(sample.profileReal,expected.profile);
  assert(Number.isInteger(expected.uid)&&expected.uid>0);
  assert.equal(sample.uid,expected.uid);
  const ticks=frameStartTicks(sample.initialStat,expected.pid);
  assert.equal(ticks,frameStartTicks(sample.finalStat,expected.pid));
  assert(exactFile.test(sample.exe)&&sample.exe===sample.finalExe);
  assert(Array.isArray(sample.argv));
  for(const effective of [sample.effectiveStart,sample.effectiveEnd])
    validateEffectiveProfile({pid:expected.pid,profile:expected.profile,sample:effective,argv:sample.argv,before:expected.privateDirectory,after:sample.privateDirectory});
  const mount=path.dirname(sample.exe);
  const entries=sample.mountInfo.split('\n').map(line=>line.split(' - ')).filter(([a,b])=>b&&a.split(' ')[4]===mount);
  assert(entries.length===1&&/^fuse(?:\.[A-Za-z0-9._-]+)? /.test(entries[0][1]),'Exact live AppImage FUSE mount absent or ambiguous');
  assert(digest.test(expected.asarSHA256)&&sample.asarSHA256===expected.asarSHA256);
  // The caller still has to check the outer artifact, read stable ASAR bytes,
  // and observe closure. This is an admission snapshot, not a runtime pass.
  return Object.freeze({kind:'exact-fuse-process-admission',pid:expected.pid,startTicks:ticks,asarSHA256:sample.asarSHA256,qualified:false});
}
