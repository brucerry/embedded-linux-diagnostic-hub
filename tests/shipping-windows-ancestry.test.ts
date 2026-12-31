import assert from 'node:assert/strict';
import test from 'node:test';
import { windowsAncestry } from './fixtures/shipping-processes.mts';
import { ProcessSampler } from './fixtures/memory-resource-processes';
import { readProductCensus } from '../scripts/lib/shipping-census.mjs';

function processRow(pid: number, parent: number, tick: number) {
    return {
        pid,
        parent,
        created: '2026-12-30T11:06:52.' + String(tick).padStart(7, '0') + 'Z',
        rssBytes: 32,
    };
}
test('A Windows orphan with a reused parent PID predates launch and is unrelated to the new root', async () => {
    const orphan = processRow(8, 11, 100),
        other = processRow(9, 8, 101);
    const wrapper = processRow(11, 4, 102),
        main = processRow(12, 11, 102),
        helper = processRow(13, 12, 103);
    for (const before of [
        [orphan, other],
        [processRow(11, 4, 99), orphan, other],
    ]) {
        const project = windowsAncestry(before);
        const current = [wrapper, main, helper, orphan, other];
        let rows = project(current);
        assert.equal(rows.length, current.length);
        assert.equal(orphan.parent, 11);
        assert.equal(rows[3].parent, 0);
        const sampler = new ProcessSampler([11, 12], async () => rows);
        assert.deepEqual(
            (await sampler.sample()).map((r) => r.pid),
            [11, 12, 13],
        );
        assert.deepEqual(readProductCensus(rows, [11]), [wrapper, main, helper]);
        rows = project([orphan, other, { ...helper, parent: 1 }]);
        await assert.rejects(sampler.assertExited(), /still running/);
        rows = project([orphan, other]);
        await sampler.assertExited();
    }
});
test('A new child, a new birth on an old PID and uncertain times stay in both Windows observations', async () => {
    const initial = processRow(8, 11, 100);
    const wrapper = processRow(11, 4, 102);
    const project = windowsAncestry([initial]);
    for (const child of [
        processRow(8, 11, 103),
        processRow(8, 11, 102),
        processRow(9, 11, 99),
        { ...initial, created: 'opaque' },
    ]) {
        const rows = project([wrapper, child]);
        assert.equal(rows[1].parent, 11);
        assert.equal(readProductCensus(rows, [11]).length, 2);
        const sampler = new ProcessSampler([11], async () => rows);
        assert.equal((await sampler.sample()).length, 2);
    }
    assert.equal(windowsAncestry([initial, wrapper])([wrapper, initial])[1].parent, 11);
    assert.equal(windowsAncestry([{ ...initial, parent: 1 }])([wrapper, initial])[1].parent, 11);
    assert.throws(() => windowsAncestry([initial, initial]), /Ambiguous/);
    assert.throws(() => project([wrapper, wrapper, initial]), /Ambiguous/);
});
