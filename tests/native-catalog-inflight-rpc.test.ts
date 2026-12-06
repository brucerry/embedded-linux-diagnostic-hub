import assert from 'node:assert/strict';
import test from 'node:test';
import { NativeCaptureRepository } from '../src/features/automation/capture/native-repository';
import { catalogPage } from '../shared/capture-query';
import { productOwnership, trackProduct } from './fixtures/memory-product-registry';

test('a superseded catalog query can retain one native RPC after the current query finishes', async () => {
    let release!: () => void;
    let started!: () => void;
    const pending = new Promise<void>((r) => { release = r; });
    const admitted = new Promise<void>((r) => { started = r; });
    let pages = 0;
    const store = await NativeCaptureRepository.open(async (request) => {
        if (request.op === 'info') return { ok: true, value: { schema: 1 } };
        assert.equal(request.op, 'page');
        if (++pages === 1) {
            started();
            await pending;
        }
        return { ok: true, value: { records: [], next: null } };
    });
    trackProduct('native-repository', store);
    const old = new AbortController();
    const previous = catalogPage(store, { transport: 'serial' }, 0, old.signal);
    await admitted;
    old.abort();
    assert.deepEqual(await catalogPage(store, { transport: 'serial' }), { records: [], next: null });
    assert.equal(productOwnership().owners.rpc, 1);
    assert.deepEqual(productOwnership().nativeRpcOperations, { page: 1 });
    release();
    await previous;
    assert.equal(productOwnership().owners.rpc, 0);
    assert.deepEqual(productOwnership().nativeRpcOperations, {});
});

test('the accounting identifies an in-flight info refresh separately and clears on rejection', async () => {
    let start!: () => void;
    let fail!: (error: Error) => void;
    const signal = new Promise<void>((r) => { start = r; });
    const held = new Promise<never>((_r, reject) => { fail = reject; });
    let calls = 0;
    const store = await NativeCaptureRepository.open(async (request) => {
        if (request.op === 'page') return { ok: true, value: { records: [], next: null } };
        assert.equal(request.op, 'info');
        if (++calls === 1) return { ok: true, value: { schema: 1 } };
        start();
        return held;
    });
    trackProduct('native-repository', store);
    const current = catalogPage(store, { transport: 'serial' });
    await signal;
    assert.deepEqual(productOwnership().nativeRpcOperations, { info: 1 });
    assert.equal(productOwnership().owners.rpc, 1);
    const failure = assert.rejects(current, /held refresh failed/);
    fail(new Error('held refresh failed'));
    await failure;
    assert.deepEqual(productOwnership().nativeRpcOperations, {});
    assert.equal(productOwnership().owners.rpc, 0);
});
