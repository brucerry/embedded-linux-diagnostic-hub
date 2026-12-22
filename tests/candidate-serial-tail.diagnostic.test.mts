import assert from 'node:assert/strict';
import test from 'node:test';
import { installProductSerial } from './fixtures/memory-product-serial';

test('actual fixture retains primary suffix across partial config, explicit reset prevents fault-search collision',async()=>{
    const descriptor=Object.getOwnPropertyDescriptor(navigator,'serial');
    const serial=installProductSerial();
    const port=serial.port;
    await port.open({baudRate:115200,dataBits:8,stopBits:1,parity:'none',flowControl:'none',bufferSize:65536});
    const reader=port.readable!.getReader(),writer=port.writable!.getWriter();
    const tail='native-aggregate-200000';
    async function capture(){
        await writer.write(new TextEncoder().encode('fixture\n'));
        const output=[];
        let remaining=32768+Buffer.byteLength('\r\nqualification# ');
        while(remaining>0){
            const chunk=await reader.read();
            assert.ok(!chunk.done);
            output.push(Buffer.from(chunk.value));
            remaining-=chunk.value.byteLength;
        }
        assert.equal(remaining,0);
        while(serial.snapshot().pumping)await new Promise(r=>setImmediate(r));
        return Buffer.concat(output);
    }
    try{
        serial.configure({bytes:32768,tail});
        const first=await capture();
        assert.ok(first.includes(tail));
        serial.configure({bytes:32768,delayMs:0});
        const leaked=await capture();
        assert.ok(leaked.includes(tail),'Reproduce prior fault response suffix leak');
        serial.configure({tail:''});
        serial.configure({bytes:32768,delayMs:0});
        const isolated=await capture();
        assert.equal(isolated.includes(tail),false);
        assert.equal(isolated.length,first.length);
        assert.ok(isolated.subarray(0,32768).equals(Buffer.alloc(32768,120)));
    }finally{
        await reader.cancel();reader.releaseLock();writer.releaseLock();await port.close();
        if(descriptor)Object.defineProperty(navigator,'serial',descriptor);
        else Reflect.deleteProperty(navigator,'serial');
    }
});
