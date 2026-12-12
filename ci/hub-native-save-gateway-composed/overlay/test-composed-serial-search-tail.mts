import assert from 'node:assert/strict';
import {installProductSerial} from './memory-product-serial';
import {matchesCapture} from '../../shared/capture-query';

const tail = 'native-aggregate-search-fixture';
const fixture = installProductSerial();
const port = fixture.port;
const encoder = new TextEncoder();
await port.open({baudRate:115200});
assert.ok(port.readable && port.writable);
const reader = port.readable.getReader(), writer = port.writable.getWriter();
const collect = async (command: string, checkActive = false) => {
    await writer.write(encoder.encode(command));
    if(checkActive) assert.throws(() => fixture.configure({tail:''}),/Finish current fixture response/);
    const payload = await reader.read();
    const prompt = await reader.read();
    assert.deepEqual(prompt.value,encoder.encode('\r\nqualification# '));
    for(let i=0;i<60&&fixture.snapshot().pumping;i++) await new Promise(resolve=>setTimeout(resolve,0));
    const state = fixture.snapshot();
    assert.ok(!state.remaining&&!state.promptPending&&!state.pumping);
    assert.ok(payload.value);
    return payload.value;
};
try {
    fixture.configure({bytes:64,tail,delayMs:0});
    const success = [await collect('qa-success-1',true),await collect('qa-success-2')];
    const shared = [await collect('qa-fault-1'),await collect('qa-fault-2'),await collect('qa-fault-3')];
    fixture.configure({tail:''});
    const isolated = [await collect('qa-fault-1'),await collect('qa-fault-2'),await collect('qa-fault-3')];
    const find = async (faults:Uint8Array[]) => {
        const matches=[];
        const frames=[...success,...faults];
        for(const [i,bytes] of frames.entries()){
            const result=await matchesCapture({
                async *read(){yield {type:'frame',frame:{stream:'serial',bytes}};}
            } as any, {
                id:String(i),state:i<2?'complete':'incomplete',
                header:{transport:'serial',command:'qa entries',name:'qa entries'}
            } as any, {filter:{transport:'serial',query:tail}});
            if(result)matches.push(i);
        }
        return matches;
    };
    assert.deepEqual(await find(shared),[0,1,2,3,4]);
    assert.deepEqual(await find(isolated),[0,1]);
} finally {
    await reader.cancel();
    reader.releaseLock();
    writer.releaseLock();
    await port.close();
    delete (navigator as any).serial;
}
console.log('Actual synthetic Serial fixture and product search: shared payload five; isolated payload two; active reconfiguration refused.');
