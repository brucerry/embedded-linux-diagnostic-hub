import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,symlink,link,chmod,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {newReceipt,readReceipt} from './receipt.mjs';
import {runNativeNormalSchedule} from './schedule.mjs';
const p='a'.repeat(64), q='b'.repeat(64), expect={mode:'normal',packageSHA256:p,payloadSHA256:q};
async function fixture(t,cleanExit=true){
  const dir=await mkdtemp(path.join(tmpdir(),'hub-receipt-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const f=path.join(dir,'run.jsonl');const out=newReceipt(f);let ms=0;
  try{
    await runNativeNormalSchedule({now:()=>ms,cycle:async()=>{ms+=18000;return {payloadSHA256:q}},emit:out.emit,packageSHA256:p});
    if(cleanExit) out.emit({type:'exit',mode:'normal',result:'clean',ms:ms+1});
  } finally{out.close()}
  return {dir,f};
}
test('native schedule and clean exit yield a private, read-back timing receipt',async t=>{
  const {f}=await fixture(t);const x=await readReceipt(f,expect);
  assert.equal(x.completedCycles,100);assert.equal(x.qualificationVerified,false);
});
test('missing exit or appended rows are refused',async t=>{
  const {f}=await fixture(t,false);
  await assert.rejects(readReceipt(f,expect),/Incomplete run/);
  const a=await fixture(t);
  await writeFile(a.f,'{"ms":2106002}\n',{flag:'a'});
  await assert.rejects(readReceipt(a.f,expect),/Unexpected extra/);
});
test('rejects overwrite, symlink, hardlink and exposed mode',async t=>{
  const {dir,f}=await fixture(t);
  assert.throws(()=>newReceipt(f),{code:'EEXIST'});
  const alias=path.join(dir,'alias');
  await symlink(f,alias);await assert.rejects(readReceipt(alias,expect),/private regular file/);
  await link(f,alias+'2');await assert.rejects(readReceipt(f,expect),/private regular file/);
  const b=await fixture(t);await chmod(b.f,0o644);
  await assert.rejects(readReceipt(b.f,expect),/private regular file/);
});
