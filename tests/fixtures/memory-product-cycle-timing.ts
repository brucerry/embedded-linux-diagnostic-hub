import assert from 'node:assert/strict';

const phases = [
    'cycle-entry', 'serial-start', 'serial-worker-drain', 'catalog-seed',
    'results-and-exports', 'held-viewer', 'serial-lifecycle', 'ssh',
    'clear-and-reopen', 'profile-accounting', 'output-custody', 'cycle-receipt',
] as const;

/** Diagnostic elapsed wall time only; no new waits, hooks into product code or raw data. */
export function newCycleTiming(start: number, now = () => performance.now()) {
    assert.ok(Number.isFinite(start));
    let last = start, index = 0, finished = false;
    const durations: Record<string, number> = {};
    function close(at: number) {
        assert.ok(Number.isFinite(at) && at >= last, 'Invalid monotonic elapsed time');
        const ms = Math.round(at - start) - Math.round(last - start);
        durations[phases[index]] = ms;
        last = at;
    }
    return {
        mark(next: string) {
            assert.ok(!finished && phases[index + 1] === next, 'Missing or unordered timing phase');
            close(now());
            index++;
        },
        finish(end: number) {
            assert.ok(!finished && index === phases.length - 1, 'Incomplete timing phases');
            close(end);
            finished = true;
            return durations;
        },
    };
}
