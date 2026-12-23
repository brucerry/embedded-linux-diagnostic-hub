import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeExportIngress } from '../electron/native-export-ingress';
import {
    assertNativeCancelState,
    observeNativeCancel,
    type NativeCancelState,
} from './fixtures/memory-product-native-cancel-observer';

const captureId = '12345678-1234-4234-9234-123456789012';
const start = { op: 'start', id: 11, format: 'json', scope: { ids: [captureId] } };
const cancel = { op: 'cancel', id: 11 };
const sender = { senderFrame: {} };
function fixture(options?: { differentPromise?: boolean; synchronousRefusal?: Error }) {
    let finish!: (value: 'cancelled' | 'saved') => void;
    let fail!: (error: Error) => void;
    const pending = new Promise<'cancelled' | 'saved'>((ok, reject) => {
        finish = ok;
        fail = reject;
    });
    const calls: unknown[][] = [];
    let state: 'idle' | 'active' | 'unresolved' = 'idle';
    const router = {
        dispatch(event: { senderFrame: object }, request: unknown) {
            calls.push([event, request]);
            if (calls.length === 2 && options?.synchronousRefusal) throw options.synchronousRefusal;
            state = 'active';
            return calls.length === 2 && options?.differentPromise
                ? pending.then((value) => value)
                : pending;
        },
        state: () => state,
    };
    const original = router.dispatch;
    const trace = observeNativeCancel(router, captureId);
    return {
        router,
        trace,
        pending,
        original,
        calls,
        finish(value: 'cancelled' | 'saved') {
            state = 'idle';
            finish(value);
        },
        fail(error: Error) {
            state = 'unresolved';
            fail(error);
        },
    };
}

test('native Cancel observation joins the same authorized frame, request ID and promise', async () => {
    const f = fixture();
    assert.equal(f.router.dispatch(sender, start), f.pending);
    assert.equal(f.trace.status().sameCancel, false);
    assert.throws(() => f.trace.finish());
    assert.equal(f.router.dispatch(sender, cancel), f.pending);
    assert.deepEqual(f.calls, [
        [sender, start],
        [sender, cancel],
    ]);
    assert.deepEqual(f.trace.status(), {
        start: true,
        sameCancel: true,
        invalid: false,
        outcome: 'pending',
    });
    assert.throws(() => f.trace.finish());
    f.finish('cancelled');
    await f.pending;
    f.trace.finish();
    assert.equal(f.router.dispatch, f.original);
});

test('wrong scope, frame, identity, promise, duplicate and rejected router calls never qualify', async () => {
    const wrongScope = fixture();
    wrongScope.router.dispatch(sender, { ...start, scope: { ids: ['different'] } });
    wrongScope.router.dispatch(sender, cancel);
    assert.equal(wrongScope.trace.status().invalid, true);
    for (const [event, request, different] of [
        [{ senderFrame: {} }, cancel, false],
        [sender, { ...cancel, id: 12 }, false],
        [sender, cancel, true],
    ] as const) {
        const f = fixture({ differentPromise: different });
        f.router.dispatch(sender, start);
        f.router.dispatch(event, request);
        f.finish('cancelled');
        await f.pending;
        assert.equal(f.trace.status().invalid, true);
        assert.throws(() => f.trace.finish());
        assert.notEqual(f.router.dispatch, f.original);
    }
    const duplicate = fixture();
    duplicate.router.dispatch(sender, start);
    duplicate.router.dispatch(sender, cancel);
    duplicate.router.dispatch(sender, cancel);
    assert.equal(duplicate.trace.status().invalid, true);
    const error = Error('ordinary trusted router refusal');
    const refused = fixture({ synchronousRefusal: error });
    refused.router.dispatch(sender, start);
    assert.throws(
        () => refused.router.dispatch(sender, cancel),
        (e) => e === error,
    );
    assert.equal(refused.trace.status().invalid, true);
    assert.equal(refused.trace.status().sameCancel, false);
});

test('a resolved save, missing observation or unresolved cleanup cannot retire as Cancel', async () => {
    const saved = fixture();
    saved.router.dispatch(sender, start);
    saved.router.dispatch(sender, cancel);
    saved.finish('saved');
    await saved.pending;
    assert.throws(() => saved.trace.finish(), /cancelled/);
    const unresolved = fixture();
    unresolved.router.dispatch(sender, start);
    unresolved.router.dispatch(sender, cancel);
    unresolved.fail(Error('unresolved'));
    await assert.rejects(unresolved.pending);
    assert.equal(unresolved.trace.status().outcome, 'rejected');
    assert.throws(() => unresolved.trace.finish());

    const held: NativeCancelState = {
        trace: { start: true, sameCancel: false, invalid: false, outcome: 'pending' },
        read: { action: 'hold', entered: true, released: false },
        activeReads: 1,
        saveInvoked: true,
        downloads: 0,
        route: 'active',
        exportOwner: 'active',
        owners: { writer: 0, reader: 1, pin: 1, export: 1, rpc: 0, cleanup: 0 },
    };
    assertNativeCancelState(held, 'held');
    assert.throws(() => assertNativeCancelState(held, 'cancel-admitted'));
    const admitted = { ...held, trace: { ...held.trace, sameCancel: true } };
    assertNativeCancelState(admitted, 'cancel-admitted');
    assert.throws(() => assertNativeCancelState({ ...admitted, downloads: 1 }, 'cancel-admitted'));
    assert.throws(() => assertNativeCancelState({ ...admitted, read: null }, 'cancel-admitted'));
    const retired: NativeCancelState = {
        ...admitted,
        trace: { ...admitted.trace, outcome: 'cancelled' },
        read: { action: 'hold', entered: true, released: true },
        activeReads: 0,
        route: 'idle',
        exportOwner: 'idle',
        owners: { writer: 0, reader: 0, pin: 0, export: 0, rpc: 0, cleanup: 0 },
    };
    assertNativeCancelState(retired, 'retired');
    assert.throws(() => assertNativeCancelState({ ...retired, route: 'unresolved' }, 'retired'));
    assert.throws(() => assertNativeCancelState({ ...retired, owners: undefined }, 'retired'));
    assert.throws(() =>
        assertNativeCancelState(
            {
                ...retired,
                owners: { ...retired.owners, cleanup: 1 },
            },
            'retired',
        ),
    );
});

test('actual ingress correlates accepted Cancel to its held start without invoking a native host', async () => {
    let markEntered!: () => void;
    let release!: (value: 'cancelled') => void;
    const entered = new Promise<void>((resolve) => {
        markEntered = resolve;
    });
    const owned = new Promise<'cancelled'>((resolve) => {
        release = resolve;
    });
    const generation = {};
    let cancels = 0;
    const ingress = createNativeExportIngress({
        async open() {
            return {
                exportOwned(owner, id, format, scope) {
                    assert.equal(owner, generation);
                    assert.equal(id, start.id);
                    assert.equal(format, 'json');
                    assert.deepEqual(scope.ids, [captureId]);
                    markEntered();
                    return owned;
                },
                cancelOwnedExport(owner, id) {
                    assert.equal(owner, generation);
                    assert.equal(id, start.id);
                    cancels++;
                    return owned;
                },
            };
        },
        admissible: (owner) => owner === generation,
        unresolved: () => false,
    });
    const router = {
        dispatch(event: typeof sender, request: unknown) {
            assert.equal(event.senderFrame, sender.senderFrame);
            return ingress.dispatch(generation, request);
        },
        state: ingress.state,
    };
    const trace = observeNativeCancel(router, captureId);
    const initial = router.dispatch(sender, start);
    await entered;
    assert.equal(router.dispatch(sender, cancel), initial);
    assert.equal(cancels, 1);
    assert.equal(trace.status().sameCancel, true);
    assert.throws(() => trace.finish());
    release('cancelled');
    await initial;
    trace.finish();
    assert.equal(router.state(), 'idle');
});
