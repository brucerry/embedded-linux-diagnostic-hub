import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installProductSerial, productSerialFaultMode } from './fixtures/memory-product-serial';
test('actual synthetic WebStreams preserve a known tail across output chunks and close normally', async (t) => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'serial');
    t.after(() => {
        if (original) Object.defineProperty(navigator, 'serial', original);
        else delete (navigator as unknown as { serial?: unknown }).serial;
    });
    const fixture = installProductSerial();
    fixture.configure({ bytes: 21, chunkBytes: 4, tail: 'END' });
    await fixture.port.open({
        baudRate: 115200,
        dataBits: 8,
        parity: 'none',
        stopBits: 1,
        flowControl: 'none',
        bufferSize: 16384,
    });
    const reader = fixture.port.readable!.getReader(),
        writer = fixture.port.writable!.getWriter();
    const expected = Buffer.from('x'.repeat(18) + 'END\r\nqualification# '),
        chunks: Uint8Array[] = [];
    let received = 0;
    await writer.write(new Uint8Array([65]));
    while (received < expected.length) {
        const value = await reader.read();
        assert.equal(value.done, false);
        assert.ok(value.value);
        chunks.push(value.value);
        received += value.value.length;
        assert.ok(received <= expected.length);
    }
    assert.deepEqual(Buffer.concat(chunks), expected);
    await reader.cancel();
    reader.releaseLock();
    writer.releaseLock();
    await fixture.port.close();
    assert.equal(fixture.snapshot().writes, 1);
    assert.equal(fixture.snapshot().pumping, false);
    assert.equal(fixture.snapshot().closes, 1);
});

test('two primary captures keep the search marker; the following fault captures cannot inherit it', async (t) => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'serial');
    t.after(() => {
        if (original) Object.defineProperty(navigator, 'serial', original);
        else delete (navigator as unknown as { serial?: unknown }).serial;
    });
    const fixture = installProductSerial(),
        marker = 'native-aggregate-200000';
    fixture.configure({ bytes: 64, chunkBytes: 16, tail: marker });
    await fixture.port.open({
        baudRate: 115200,
        dataBits: 8,
        stopBits: 1,
        parity: 'none',
        flowControl: 'none',
        bufferSize: 16384,
    });
    const reader = fixture.port.readable!.getReader(),
        writer = fixture.port.writable!.getWriter();
    const collect = async (bytes: number) => {
        await writer.write(new Uint8Array([65]));
        const chunks: Uint8Array[] = [];
        const size = bytes + Buffer.byteLength('\r\nqualification# ');
        for (let n = 0; n < size;) {
            const packet = await reader.read();
            assert.equal(packet.done, false);
            assert.ok(packet.value);
            chunks.push(packet.value);
            n += packet.value.length;
            assert.ok(n <= size);
        }
        while (fixture.snapshot().pumping)
            await new Promise<void>((resolve) => setImmediate(resolve));
        return Buffer.concat(chunks);
    };
    try {
        for (let i = 0; i < 2; i++)
            assert.equal(await collect(64).then((bytes) => bytes.includes(marker)), true);
        // The prior faulty configuration reproduces why exact Results search found other rows.
        fixture.configure({ bytes: productSerialFaultMode.bytes, delayMs: 0 });
        assert.equal((await collect(productSerialFaultMode.bytes)).includes(marker), true);
        fixture.configure(productSerialFaultMode);
        const output = await collect(productSerialFaultMode.bytes);
        assert.equal(output.includes(marker), false);
        assert.equal(
            output.toString(),
            'x'.repeat(productSerialFaultMode.bytes) + '\r\nqualification# ',
        );
    } finally {
        await reader.cancel();
        reader.releaseLock();
        writer.releaseLock();
        await fixture.port.close();
    }
});
