import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {openSavePort} from './electron-save-port.mjs';
import {requireExportJoined} from './owner-witness.mjs';
import {readOwnedOutput} from './snapshot.mjs';

export async function exerciseNativeSave({host, outputRoot, ui, verifyRetry, signal}) {
  assert(typeof verifyRetry==='function' && typeof host.snapshot==='function');
  const active=()=>signal?.throwIfAborted();
  active();
  const directory=await mkdtemp(join(outputRoot,'native-save-'));
  const original=join(directory,'report.json'), rejected=join(directory,'refused');
  const originalBytes=Buffer.from('existing report'); const sentinel=Buffer.from('existing directory content');
  const read=(root,name,limit=128*1024**2)=>readOwnedOutput(root,name,limit);
  let port;
  try {
    await mkdir(rejected,{mode:0o700});
    await writeFile(original,originalBytes,{flag:'wx', mode:0o600});
    await writeFile(join(rejected,'keep'),sentinel,{flag:'wx',mode:0o600});
    port=await openSavePort(host.application,{directory,original,rejected});
    const joined=()=>requireExportJoined(()=>host.snapshot(),{signal});
    const files=async()=>{
      assert.deepEqual((await readdir(directory)).sort(),['refused','report.json']);
      assert.deepEqual(await readdir(rejected),['keep']);
      assert.deepEqual(await read(rejected,'keep'),sentinel);
    };
    await joined();
    active(); await ui.start();
    await ui.waitHeld(port);
    assert.deepEqual(await port.state(),{count:1,held:true});
    await ui.cancel();
    await port.release();
    await ui.waitNotice('Export cancelled.');
    await joined(); await files();
    assert.deepEqual(await read(directory,'report.json'),originalBytes);
    active(); await ui.start();
    await ui.waitNotice('Export did not complete; stored captures are retained.');
    assert.equal((await port.state()).count,2);
    await joined(); await files();
    assert.deepEqual(await read(directory,'report.json'),originalBytes);
    active(); await ui.start();
    await ui.waitNotice('Export saved.');
    assert.equal((await port.state()).count,3);
    await joined(); await files();
    const bytes=await read(directory,'report.json');
    assert(!bytes.equals(originalBytes));
    assert.equal(await verifyRetry(bytes),true,'Retry does not match independent capture');
    active();
    return {exportOwners:0,retryBytes:bytes.length,retrySHA256:createHash('sha256').update(bytes).digest('hex'), memoryQualified:false};
  } finally {
    try{await port?.close()}finally{await rm(directory,{recursive:true,force:true})}
  }
}
