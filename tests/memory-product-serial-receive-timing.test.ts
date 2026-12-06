import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformWithEsbuild } from 'vite';
import { createSerialReceiveTiming } from './fixtures/memory-product-serial-receive-timing';
import { instrumentProductSource } from './fixtures/memory-product-instrument';

test('bounded counters ignore stale operation spans and keep the actual active count', () => {
    let t = 0;
    const probe = createSerialReceiveTiming(() => t);
    assert.equal(probe.mark(), undefined);
    probe.begin();
    const a = probe.mark();
    assert.throws(() => probe.begin(), /already started/);
    t = 1; probe.add('capture', a);
    const late = probe.mark();
    t = 3;
    assert.equal(probe.finish().counts.capture.ns, 1000000);
    probe.begin();
    probe.add('read', late);
    const b = probe.mark(); t = 5; probe.add('terminal', b);
    const next = probe.finish();
    assert.deepEqual(next.counts.terminal, { calls: 1, ns: 2000000 });
    assert.equal(next.counts.read.calls, 0);
});

test('exact Serial source still awaits each step; the observation adds no promise boundary', async () => {
    const path = 'src/features/serial/session.ts';
    const src = readFileSync(path, 'utf8');
    const built = instrumentProductSource(src, '/' + path, 'results-tail-search')!;
    for (const [step, name] of [['read','Read'],['capture','Capture'],['terminal','Terminal']]) {
        assert.ok(built.code.includes("__rxTiming.add('" + step + "', __rx" + name + ')'));
    }
    await transformWithEsbuild(built.code, path, {loader:'ts'});
    assert.throws(() => instrumentProductSource(src+'\n', '/' + path, 'results-tail-search'));
});
