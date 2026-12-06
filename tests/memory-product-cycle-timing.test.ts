import assert from 'node:assert/strict';
import test from 'node:test';
import { newCycleTiming } from './fixtures/memory-product-cycle-timing';

test('ordered marks partition rounded elapsed time with zero-width slots', () => {
    let t = 42.4;
    const timing = newCycleTiming(t, () => t);
    const marks = ['serial-start','serial-worker-drain','catalog-seed','results-and-exports','held-viewer','serial-lifecycle','ssh','clear-and-reopen','profile-accounting','output-custody','cycle-receipt'];
    marks.forEach((mark, i) => { if (i !== 5) t += 10.45; timing.mark(mark); });
    const phases = timing.finish(t + 4);
    assert.equal(Object.values(phases).reduce((a, b) => a + b), Math.round(t + 4 - 42.4));
    assert.equal(phases['held-viewer'], 0);
    assert.throws(() => timing.finish(t + 5), /Incomplete/);
});
test('refuses incomplete, reordered, duplicate and non-monotonic receipts', () => {
    assert.throws(() => newCycleTiming(10).finish(11), /Incomplete/);
    const a = newCycleTiming(10, () => 9);
    assert.throws(() => a.mark('catalog-seed'), /unordered/);
    assert.throws(() => a.mark('serial-start'), /monotonic/);
    const b = newCycleTiming(0, () => 1);
    b.mark('serial-start');
    assert.throws(() => b.mark('serial-start'), /unordered/);
});
