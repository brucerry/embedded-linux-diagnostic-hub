import assert from 'node:assert/strict';
import {lstat,realpath} from 'node:fs/promises';

export async function privateProfileFrame(profile, uid) {
  assert(Number.isSafeInteger(uid)&&uid>0);
  assert.equal(await realpath(profile),profile,'Profile path must be canonical');
  const d=await lstat(profile,{bigint:true});
  assert(d.isDirectory()&&d.uid===BigInt(uid)&&(d.mode&0o077n)===0n,'Profile must be a private directory owned by the test UID');
  return Object.freeze({dev:d.dev,ino:d.ino});
}

export function validateEffectiveProfile({pid, profile, sample, argv, before, after}) {
  assert(Number.isSafeInteger(pid)&&pid>1);
  assert.equal(sample?.pid,pid,'Electron profile response is not from the admitted process');
  assert.equal(sample?.profile,profile,'Electron is not using the exact private test profile');
  assert.deepEqual(after,before,'Isolated profile directory identity changed');
  const args=argv.filter(arg=>typeof arg==='string'&&arg.startsWith('--user-data-dir'));
  assert(args.length===0||(args.length===1&&args[0]==='--user-data-dir='+profile),'Conflicting profile arguments');
}
