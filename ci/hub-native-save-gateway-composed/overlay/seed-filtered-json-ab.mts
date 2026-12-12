import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {NativeCaptureStore} from '../../electron/capture-store';
import {CaptureWriter} from '../../shared/capture-writer';
const tail='filtered-json-ab-owned-search-tail';
const stamp='2026-12-12T20:00:00.000Z';
assert.equal(process.argv.length,3);
const profile=process.argv[2];
assert.ok(path.isAbsolute(profile)&&path.normalize(profile)===profile);
assert.match(path.basename(profile),/^profile$/);
const parent=path.dirname(profile);
assert.match(path.basename(parent),/^\.filterab\.[A-Za-z0-9]{8}$/);
assert.equal(await fs.realpath(profile),profile);
const st=await fs.lstat(profile);
assert.ok(st.isDirectory()&&st.uid===process.getuid()&&(st.mode&0o777)===0o700);
assert.deepEqual(await fs.readdir(profile),[]);
const store=await NativeCaptureStore.open(profile,{profileOwned:true});
try{
    const w=await CaptureWriter.begin(store,{transport:'serial',receiveTimeSource:'local-client',
        runId:'filter-ab-local-only',stepId:'fixture',name:'Synthetic export capture',
        command:'fixture command',startedAt:stamp});
    const h=createHash('sha256'),chunk=Buffer.alloc(65536,120);
    for(let i=0;i<(process.env.HUB_FILTERED_QUOTA_SEED==='1'?4:528);i++){await w.append(chunk,stamp,'serial');h.update(chunk);}
    const marker=Buffer.from(tail);
    await w.append(marker,stamp,'serial');h.update(marker);
    const capture=await w.finish('prompt-observed');
    assert.equal(capture.committedBytes,(process.env.HUB_FILTERED_QUOTA_SEED==='1'?262144:33*1024**2)+marker.byteLength);
    assert.equal(capture.state,'complete');
    const stored=createHash('sha256');
    for await(const ev of store.read(capture.id))if(ev.type==='frame')stored.update(ev.frame.bytes);
    assert.equal(stored.digest('hex'),h.digest('hex'));
    assert.equal((await store.page()).records.length,1);
    console.log('exact closed synthetic capture verified');
}finally{await store.close();}
