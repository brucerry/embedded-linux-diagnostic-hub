import assert from 'node:assert/strict';
import { lstat,realpath,readdir } from 'node:fs/promises';
import { basename,resolve,dirname } from 'node:path';
import { NativeCaptureStore } from '../../electron/capture-store';
import { CaptureWriter } from '../../shared/capture-writer';
import { observeNativeCapture } from './read-sealed-canary';
async function seed(root:string) {
 const uid=process.getuid?.(),stat=await lstat(root),parent=await lstat(dirname(root));
 assert.ok(uid && resolve(root)===root && /^[.]a[.]\w{8}$/.test(basename(dirname(root))) && basename(root)==='profile');
 assert.equal(await realpath(root),root);
 for (const s of [stat,parent]) assert.ok(s.isDirectory()&&s.uid===uid&&(s.mode&0o777)===0o700);
 assert.deepEqual(await readdir(root),[]);
 const stamp='2026-12-12T04:02:28.000Z';
 const s=await NativeCaptureStore.open(root,{profileOwned:true});
 let record;
 try {
 const w=await CaptureWriter.begin(s,{transport:'serial',receiveTimeSource:'local-client',runId:'fixture',stepId:'one',name:'Synthetic result',command:'fixture',startedAt:stamp});
 await w.append(Buffer.alloc(262144,Buffer.from('hub-owned-fixture-0123456789ABCDEF\n')),stamp,'serial');
 record=await w.finish('prompt-observed');
 } finally {await s.close();}
 const actual=await observeNativeCapture(root,record.id,record.sequence);
 assert.equal(actual.sequence,1);
 assert.equal(actual.bytes,262144);
 assert.equal(actual.sha256,'8ad89f6473d73183263f6bc01229412f05440018bbf9d9929ee917a86300681b');
 return actual;
}
if (process.argv.length!==3) throw Error('expected the fresh fixture profile path only');
seed(process.argv[2]).then(result=>console.log(JSON.stringify(result))).catch(e=>{console.error(e.message);process.exitCode=1});
