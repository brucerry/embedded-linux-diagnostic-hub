import assert from 'node:assert/strict';
import { NativeCaptureStore } from '../../electron/capture-store';
import { frameCrc, type CaptureFrame } from '../../shared/capture-store';
async function run() {
    const data = new Uint8Array(16 * 1024).fill(65);
    const crc32 = frameCrc(data);
    const count = 64;
    const startedAt = new Date().toISOString();
    const profile = process.env.HUB_SYNC_PROFILE!;
    const store = await NativeCaptureStore.open(profile, { profileOwned: true });
    try {
        const row = await store.begin({ transport:'serial', receiveTimeSource:'local-client',
            runId:'sync-component', stepId:'timing', command:'fixture-only', name:'Synthetic sync fixture', startedAt });
        let calls=0;
        const times: number[]=[];
        for (let i=0;i<count;i+=3) {
            const frames: CaptureFrame[]=[];
            for(let j=i;j<Math.min(count,i+3);j++)frames.push({bytes:data,crc32,observation:j,offset:0,stream:'serial',totalBytes:data.length,receivedAt:startedAt});
            const a=performance.now();
            const current=await store.append(row.id,frames);
            assert.equal(current.committedFrames,i+frames.length);
            times.push(performance.now()-a);
            calls++;
        }
        const sealed=await store.seal(row.id,count*data.length,'synthetic test completed');
        assert.equal(sealed.state,'complete');
        let total=0, checked=0;
        for await(const ev of store.read(row.id)) if(ev.type==='frame'){
            assert.equal(frameCrc(ev.frame.bytes),crc32); assert.equal(ev.frame.observation,checked++);
            assert.deepEqual(ev.frame.bytes, data);
            total+=ev.frame.bytes.length;
        }
        assert.equal(total,1048576);assert.equal(checked,64);
        console.log(JSON.stringify({scope:'Node native storage component, not packaged timing',appendCalls:calls,bytes:total,frames:checked,appendTotalMs:times.reduce((x,y)=>x+y,0),releaseAcceptance:false}));
    } finally { await store.close(); }
}
void run().catch(e=>{console.error(e);process.exitCode=1;});
