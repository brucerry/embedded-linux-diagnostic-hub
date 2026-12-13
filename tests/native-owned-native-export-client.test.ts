import assert from 'node:assert/strict';
import test from 'node:test';
import { beginOwnedNativeExport } from '../shared/capture-export-client';
import type { CaptureRpcReply, CaptureRpcRequest } from '../shared/capture-rpc';
function deferred<T = void>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    const promise = new Promise<T>((accept) => {
        resolve = accept;
    });
    return { promise, resolve };
}

const id = 'fa7103d5-57ff-435d-a6c0-6c5f6bdeabcc';
const scope = { ids: ['71b485d3-f1de-41db-9d95-44d25db627ca'], title: 'Selected report' };
test('cancel coalesces clicks and cannot impersonate another operation', async () => {
    const reply = deferred<CaptureRpcReply>(),
        cancellation = deferred<CaptureRpcReply>();
    const calls: CaptureRpcRequest[] = [];
    const job = beginOwnedNativeExport(
        async (request) => {
            calls.push(request);
            return request.op === 'export-start-owned' ? reply.promise : cancellation.promise;
        },
        'json',
        scope,
        () => id,
    );
    const one = job.cancel(),
        two = job.cancel();
    assert.equal(one, two);
    assert.deepEqual(calls, [
        { op: 'export-start-owned', operationId: id, format: 'json', scope },
        { op: 'export-cancel-owned', operationId: id },
    ]);
    cancellation.resolve({ ok: true, value: 'cancelled' });
    assert.equal(await one, 'cancelled');
    reply.resolve({ ok: true, value: 'cancelled' });
    assert.equal(await job.completed, 'cancelled');
    assert.equal(await job.cancel(), 'not-active');
    assert.equal(calls.length, 2);
});
test('no active cancellation must not be confused with a final verdict', async () => {
    const end = deferred<CaptureRpcReply>();
    const job = beginOwnedNativeExport(
        async (request) =>
            request.op === 'export-start-owned' ? end.promise : { ok: true, value: 'not-active' },
        'json',
        scope,
        () => id,
    );
    assert.equal(await job.cancel(), 'not-active');
    end.resolve({ ok: true, value: 'saved' });
    assert.equal(await job.completed, 'saved');
});
test('bad terminal or an actual error never becomes a success or cancellation', async () => {
    const bad = beginOwnedNativeExport(
        async () => ({ ok: true, value: 'not-active' }),
        'json',
        scope,
        () => id,
    );
    await assert.rejects(bad.completed, /Unknown native export result/);
    const err = beginOwnedNativeExport(
        async () => ({ ok: false, error: { code: 'quota', message: 'Disk full' } }),
        'json',
        scope,
        () => id,
    );
    await assert.rejects(err.completed, { code: 'quota', message: 'Disk full' });
});
