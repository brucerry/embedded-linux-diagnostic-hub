import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeExportIngress } from '../electron/native-export-ingress';
const start = (id: number) => ({ op: 'start', id, format: 'json', scope: {} }),
    cancel = (id: number) => ({ op: 'cancel', id });
function gateOnce<T>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((done, fail) => {
        resolve = done;
        reject = fail;
    });
    return { promise, resolve, reject };
}
test('reserves before host opens; duplicate early cancel waits without creating writer', async () => {
    const open = gateOnce<any>(),
        a = {},
        b = {};
    let starts = 0;
    const x = createNativeExportIngress({
        open: () => open.promise,
        admissible: () => true,
        unresolved: () => false,
    });
    const job = x.dispatch(a, start(1));
    assert.equal(x.dispatch(a, cancel(1)), job);
    assert.equal(x.dispatch(a, cancel(1)), job);
    assert.throws(() => x.dispatch(b, cancel(1)));
    assert.throws(() => x.dispatch(b, start(1)));
    assert.equal(x.state(), 'active');
    open.resolve({
        exportOwned() {
            starts++;
            throw Error('unexpected launch');
        },
    });
    assert.equal(await job, 'cancelled');
    assert.equal(starts, 0);
    assert.equal(x.state(), 'idle');
    assert.throws(() => x.dispatch(a, start(1)), /stale/);
});
test('retired epoch before acquisition cannot start on a replacement', async () => {
    const open = gateOnce<any>(),
        old = {},
        fresh = {};
    let epoch = old,
        starts = 0;
    const x = createNativeExportIngress({
        open: () => open.promise,
        admissible: (g) => g === epoch,
        unresolved: () => false,
    });
    const job = x.dispatch(old, start(1));
    const drain = x.retire(old);
    epoch = fresh;
    assert.equal(drain, job);
    open.resolve({
        async exportOwned() {
            starts++;
            return 'saved';
        },
    });
    assert.equal(await job, 'cancelled');
    assert.equal(starts, 0);
    assert.equal(await x.dispatch(fresh, start(1)), 'saved');
});
test('after start same-owner cancel joins and cleanup refusal retains ownership', async () => {
    const opened = gateOnce<void>(),
        job = gateOnce<any>(),
        a = {},
        b = {},
        failure = Error('unresolved cleanup');
    let cancellations = 0;
    const x = createNativeExportIngress({
        open: async () => ({
            exportOwned() {
                opened.resolve();
                return job.promise;
            },
            cancelOwnedExport() {
                cancellations++;
                return job.promise;
            },
        }),
        admissible: () => true,
        unresolved: (e) => e === failure,
    });
    const r = x.dispatch(a, start(2));
    await opened.promise;
    assert.equal(x.dispatch(a, cancel(2)), r);
    assert.equal(x.dispatch(a, cancel(2)), r);
    job.reject(failure);
    await assert.rejects(r, (e) => e === failure);
    assert.equal(cancellations, 1);
    assert.equal(x.state(), 'unresolved');
    assert.throws(() => x.dispatch(b, start(1)));
});
