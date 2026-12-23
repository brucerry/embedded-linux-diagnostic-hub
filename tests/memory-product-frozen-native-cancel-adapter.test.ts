import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { prepareFrozenNativeCancelAdapter } from './fixtures/memory-product-frozen-native-cancel-adapter';
import {
    frozenNativeCancelInventory,
    frozenNativeCancelAnchors,
} from './fixtures/memory-product-frozen-native-cancel-pins';

type Source = Parameters<typeof prepareFrozenNativeCancelAdapter>[0];
type Physical = Parameters<typeof prepareFrozenNativeCancelAdapter>[2];
type Sample = Parameters<
    ReturnType<ReturnType<typeof prepareFrozenNativeCancelAdapter>['attach']>['observeHeld']
>[0];
const meta = JSON.parse(frozenNativeCancelInventory) as {
    sourceCommit: string;
    sourceTree: string;
    files: { path: string; mode: '100644' }[];
};
const source: Source = {
    sourceCommit: meta.sourceCommit,
    sourceTree: meta.sourceTree,
    realm: 'source-only',
    inventory: Buffer.from(frozenNativeCancelInventory),
    anchors: Buffer.from(frozenNativeCancelAnchors),
    files: meta.files.map(({ path, mode }) => ({ path, mode, bytes: readFileSync(path) })),
};
const captureId = '12345678-1234-4234-9234-123456789012';
const catalog = 'a'.repeat(64),
    target = 'cancel-results.json';
const parent = {
    dev: '9',
    ino: '18446744073709551615',
    kind: 'directory',
    physical: true,
    private: true,
} as const;
const tmp = {
    dev: '9',
    ino: '9007199254740993',
    name: '.diagnostic-hub-export-12345678-1234-4234-9234-123456789012.tmp',
    kind: 'file',
    physical: true,
    links: 1,
} as const;
const absent = { parent, target, final: 'ENOENT', entries: [] } as const;
const physical = { ...absent, entries: [tmp] };
const selection = () => ({ captureId, catalog, lifetime: {} });
const makeToken = () => Object.freeze(Object.create(null) as object);
const readToken = makeToken();
const readIdle = { read: null, activeReads: 0, readToken: null } as const;
const held: Sample = {
    read: { action: 'hold', entered: true, released: false },
    activeReads: 1,
    saveInvoked: true,
    downloads: 0,
    owners: { writer: 0, reader: 1, pin: 2, export: 1, rpc: 0, cleanup: 0 },
    physical,
    catalog,
    readToken,
};
const released: Sample = { ...held, read: { action: 'hold', entered: true, released: true } };
const retired: Sample = {
    ...held,
    read: { action: 'hold', entered: true, released: true },
    activeReads: 0,
    owners: { writer: 0, reader: 0, pin: 0, export: 0, rpc: 0, cleanup: 0 },
    physical: absent,
};

function fixture(scope: object = { ids: [captureId], title: 'Selected Serial captures' }) {
    const selected = selection();
    let rejectWriter!: () => void;
    let resolveWriter!: (value: boolean) => void;
    const originalJob = new Promise<boolean>((resolve, reject) => {
        resolveWriter = resolve;
        rejectWriter = () => reject(Error('mock private raw abort; never emitted'));
    });
    const frame = { senderFrame: {} };
    const host = {
        exports: new Set<Promise<boolean>>(),
        legacyExports: new Set<Promise<boolean>>(),
        ownedResultsExport: { status: () => owned },
    };
    let owned: 'active' | 'idle' | 'unresolved' = 'idle',
        state: 'active' | 'idle' | 'unresolved' = 'idle',
        closes = 0,
        cancellationCalls = 0,
        decide!: (answer: 'cancelled') => void;
    const result = new Promise<'cancelled'>((resolve) => (decide = resolve));
    const received: unknown[] = [];
    const original = function (this: unknown, event: typeof frame, request: unknown) {
        assert.equal(this, router);
        assert.equal(event, frame);
        received.push(request);
        switch ((request as { op: string }).op) {
            case 'start':
                owned = state = 'active';
                host.exports.add(originalJob);
                return result;
            case 'cancel':
                cancellationCalls++;
                return result;
            default:
                throw Error('original trusted rejection');
        }
    };
    const router = { dispatch: original, state: () => state };
    const adapter = prepareFrozenNativeCancelAdapter(source, selected, absent).attach(
        router,
        host,
        readIdle,
    );
    const start = { op: 'start', id: 3, format: 'json', scope },
        cancel = { op: 'cancel', id: 3 };
    const close = {
        lifetime: selected.lifetime,
        actualProductQuitRequested: true,
        quitBarrierReady: true,
        ordinaryRelease: true,
        fallbackUsed: false,
        code: 0,
        signal: null,
    } as const;
    return {
        adapter,
        router,
        original,
        host,
        close,
        start() {
            assert.equal(router.dispatch(frame, start), result);
            assert.equal(received.at(-1), start);
        },
        cancel() {
            assert.equal(router.dispatch(frame, cancel), result);
            assert.equal(received.at(-1), cancel);
            assert.equal(cancellationCalls, 1);
        },
        unresolved() {
            owned = 'unresolved';
        },
        release() {
            adapter.observeReadRelease(released);
        },
        async retire(raw: 'reject' | 'fulfill' | 'pending' = 'reject') {
            if (raw === 'reject') rejectWriter();
            if (raw === 'fulfill') resolveWriter(true);
            host.exports.delete(originalJob);
            owned = state = 'idle';
            decide('cancelled');
            await result;
        },
        finish() {
            assert.equal(closes++, 0);
            adapter.observeNormalClose(close);
        },
    };
}

test('fresh A3 pin check precedes attachment; wrong source or pre-existing destination refuses', () => {
    assert.throws(() =>
        prepareFrozenNativeCancelAdapter(
            { ...source, sourceCommit: 'e9bb9bc' },
            selection(),
            absent,
        ),
    );
    assert.throws(() => prepareFrozenNativeCancelAdapter(source, selection(), physical));
    assert.throws(() =>
        prepareFrozenNativeCancelAdapter(source, selection(), {
            ...absent,
            final: 'EACCES',
        } as unknown as Physical),
    );
    const prepared = prepareFrozenNativeCancelAdapter(source, selection(), absent);
    const router = {
        state: () => 'active' as const,
        dispatch: () => Promise.resolve('saved' as const),
    };
    const before = router.dispatch;
    assert.throws(() =>
        prepared.attach(
            router,
            {
                exports: new Set(),
                legacyExports: new Set(),
                ownedResultsExport: { status: () => 'idle' },
            },
            readIdle,
        ),
    );
    assert.equal(router.dispatch, before);
});
test('same A2 Promise, separate ownership, physical file retirement and ordinary exit join', async () => {
    const f = fixture();
    f.start();
    f.adapter.observeHeld(held);
    f.cancel();
    f.adapter.observeCancelAdmitted(held);
    f.release();
    await f.retire();
    assert.equal(f.adapter.observeRetired(retired), undefined);
    assert.equal(f.router.dispatch, f.original);
    assert.equal(f.finish(), undefined);
});
test('scope widening and earlier release never qualify even after ordinary dispatch', () => {
    for (const extras of [{ runId: 'other' }, { runId: undefined }, { filter: undefined }]) {
        const f = fixture({ ids: [captureId], title: 'Selected Serial captures', ...extras });
        f.start();
        assert.throws(() => f.adapter.observeHeld(held));
        assert.notEqual(f.router.dispatch, f.original);
    }
    const f = fixture();
    f.start();
    f.adapter.observeHeld(held);
    f.cancel();
    assert.throws(() =>
        f.adapter.observeCancelAdmitted({
            ...held,
            read: { action: 'hold', entered: true, released: true },
        }),
    );
    assert.throws(() => f.adapter.observeCancelAdmitted(held));
});
test('raw writer alone does not establish trusted owner; any legacy writer refuses', () => {
    {
        const f = fixture();
        f.start();
        f.unresolved();
        assert.throws(() => f.adapter.observeHeld(held));
    }
    {
        const f = fixture();
        f.start();
        f.host.legacyExports.add(Promise.resolve(true));
        assert.throws(() => f.adapter.observeHeld(held));
    }
});
test('held/admitted temp must be one exact regular single-link file under the same physical parent', () => {
    for (const p of [
        absent,
        { ...physical, entries: [tmp, tmp] },
        { ...physical, entries: [{ ...tmp, links: 2 }] },
        { ...physical, entries: [{ ...tmp, physical: false }] },
        { ...physical, parent: { ...parent, ino: '18446744073709551616' } },
    ]) {
        const f = fixture();
        f.start();
        assert.throws(() => f.adapter.observeHeld({ ...held, physical: p }));
    }
    for (const p of [
        { ...physical, parent: { ...parent, ino: '7' } },
        { ...physical, entries: [{ ...tmp, ino: '9007199254740992' }] },
        { ...physical, final: 'EXISTS' },
    ]) {
        const f = fixture();
        f.start();
        f.adapter.observeHeld(held);
        f.cancel();
        assert.throws(() => f.adapter.observeCancelAdmitted({ ...held, physical: p as Physical }));
    }
});
test('partial retirement, catalog drift, forced close, foreign lifetime and early close refuse', async () => {
    const preclose = fixture();
    assert.throws(() => preclose.finish());
    for (const row of [
        { ...retired, physical },
        { ...retired, catalog: 'b'.repeat(64) },
        { ...retired, owners: { ...retired.owners, cleanup: 1 } },
    ]) {
        const f = fixture();
        f.start();
        f.adapter.observeHeld(held);
        f.cancel();
        f.adapter.observeCancelAdmitted(held);
        f.release();
        await f.retire();
        assert.throws(() => f.adapter.observeRetired(row as Sample));
        assert.notEqual(f.router.dispatch, f.original);
    }
    for (const extra of [
        { fallbackUsed: true },
        { lifetime: {} },
        { signal: 'SIGTERM' },
        { forced: true },
    ]) {
        const f = fixture();
        f.start();
        f.adapter.observeHeld(held);
        f.cancel();
        f.adapter.observeCancelAdmitted(held);
        f.release();
        await f.retire();
        f.adapter.observeRetired(retired);
        assert.throws(() =>
            f.adapter.observeNormalClose({ ...f.close, ...extra } as typeof f.close),
        );
        assert.throws(() => f.finish());
    }
});

test('baseline read must have no token, and attach remains strictly one use', () => {
    const router = {
        state: () => 'idle' as const,
        dispatch: () => Promise.resolve('saved' as const),
    };
    const host = {
        exports: new Set<Promise<boolean>>(),
        legacyExports: new Set<Promise<boolean>>(),
        ownedResultsExport: { status: () => 'idle' as const },
    };
    const prepared = prepareFrozenNativeCancelAdapter(source, selection(), absent);
    const repurposed = { ...readIdle, readToken: makeToken() } as unknown as typeof readIdle;
    assert.throws(() => prepared.attach(router, host, repurposed));
    assert.throws(() => prepared.attach(router, host, readIdle));
});
test('read token is opaque and continuously identical through held, admitted, release and retire', async () => {
    const tokenWithData = Object.freeze(
        Object.assign(Object.create(null), { id: 'should-not-leak' }),
    ) as object;
    for (const badToken of [null, {}, tokenWithData, new Proxy(makeToken(), {})]) {
        const f = fixture();
        f.start();
        assert.throws(
            () => f.adapter.observeHeld({ ...held, readToken: badToken as object }),
            /Missing local opaque read token/,
        );
    }
    const f = fixture();
    f.start();
    f.adapter.observeHeld(held);
    f.cancel();
    assert.throws(
        () => f.adapter.observeCancelAdmitted({ ...held, readToken: makeToken() }),
        /Held read identity changed/,
    );
    const g = fixture();
    g.start();
    g.adapter.observeHeld(held);
    g.cancel();
    g.adapter.observeCancelAdmitted(held);
    assert.throws(
        () => g.adapter.observeReadRelease({ ...released, readToken: makeToken() }),
        /Held read identity changed/,
    );
    const j = fixture();
    j.start();
    j.adapter.observeHeld(held);
    j.cancel();
    j.adapter.observeCancelAdmitted(held);
    j.release();
    await j.retire();
    assert.throws(
        () => j.adapter.observeRetired({ ...retired, readToken: makeToken() }),
        /Held read identity changed/,
    );
});
test('same raw Set and exact writer member are required even when counts are unchanged', () => {
    const f = fixture();
    f.start();
    f.adapter.observeHeld(held);
    f.cancel();
    f.host.exports.clear();
    f.host.exports.add(new Promise<boolean>(() => {}));
    assert.throws(() => f.adapter.observeCancelAdmitted(held), /Raw native writer Promise changed/);
    const g = fixture();
    g.start();
    g.adapter.observeHeld(held);
    g.cancel();
    g.adapter.observeCancelAdmitted(held);
    const old = g.host.exports;
    g.host.exports = new Set(old);
    assert.throws(() => g.release(), /Native owner object changed/);
    const j = fixture();
    j.start();
    j.adapter.observeHeld(held);
    j.cancel();
    j.adapter.observeCancelAdmitted(held);
    j.host.exports.clear();
    j.host.exports.add(new Promise<boolean>(() => {}));
    assert.throws(() => j.release(), /Raw native writer Promise changed/);
});
test('no skip or early close at release, and no success unless the original raw writer rejected', async () => {
    const f = fixture();
    f.start();
    f.adapter.observeHeld(held);
    f.cancel();
    f.adapter.observeCancelAdmitted(held);
    await f.retire();
    assert.throws(() => f.adapter.observeRetired(retired), /observation out of order/);
    const g = fixture();
    g.start();
    g.adapter.observeHeld(held);
    g.cancel();
    g.adapter.observeCancelAdmitted(held);
    assert.throws(() => g.adapter.observeReadRelease({ ...released, physical: absent }));
    const j = fixture();
    j.start();
    j.adapter.observeHeld(held);
    j.cancel();
    j.adapter.observeCancelAdmitted(held);
    assert.throws(() => j.adapter.observeReadRelease({ ...released, activeReads: 0 }));
    for (const verdict of ['fulfill', 'pending'] as const) {
        const k = fixture();
        k.start();
        k.adapter.observeHeld(held);
        k.cancel();
        k.adapter.observeCancelAdmitted(held);
        k.release();
        await k.retire(verdict);
        assert.throws(() => k.adapter.observeRetired(retired));
        assert.notEqual(k.router.dispatch, k.original);
    }
});

test('own Set size or values accessors never substitute for original native custody', async () => {
    let touched = 0;
    const trap = {
        get() {
            touched++;
            throw Error('own Set property consulted');
        },
    };
    const f = fixture();
    Object.defineProperties(f.host.exports, { size: trap, values: trap });
    Object.defineProperty(f.host.legacyExports, 'size', trap);
    f.start();
    f.adapter.observeHeld(held);
    f.cancel();
    f.adapter.observeCancelAdmitted(held);
    f.release();
    await f.retire();
    f.adapter.observeRetired(retired);
    f.finish();
    assert.equal(touched, 0);
});
test('genuine unchanged Sets cannot hide a pre-existing, legacy, or residual writer', async () => {
    const hidden = new Promise<boolean>(() => {});
    const preOwned = new Set([hidden]);
    Object.defineProperty(preOwned, 'size', { value: 0 });
    const attached = prepareFrozenNativeCancelAdapter(source, selection(), absent);
    const router = {
        state: () => 'idle' as const,
        dispatch: () => Promise.resolve('saved' as const),
    };
    const original = router.dispatch;
    assert.throws(() =>
        attached.attach(
            router,
            {
                exports: preOwned,
                legacyExports: new Set(),
                ownedResultsExport: { status: () => 'idle' as const },
            },
            readIdle,
        ),
    );
    assert.equal(router.dispatch, original);
    const f = fixture();
    f.start();
    const legacy = f.host.legacyExports;
    legacy.add(hidden);
    Object.defineProperty(legacy, 'size', { value: 0 });
    assert.throws(() => f.adapter.observeHeld(held));
    assert.equal(f.host.legacyExports, legacy);
    const g = fixture();
    g.start();
    g.adapter.observeHeld(held);
    g.cancel();
    g.adapter.observeCancelAdmitted(held);
    g.release();
    await g.retire();
    const raw = g.host.exports;
    raw.add(hidden);
    Object.defineProperty(raw, 'size', { value: 0 });
    assert.throws(() => g.adapter.observeRetired(retired));
    assert.equal(g.host.exports, raw);
    assert.notEqual(g.router.dispatch, g.original);
});
test('genuine unchanged Set with forged values iterator cannot disguise a replacement writer', () => {
    const f = fixture();
    f.start();
    f.adapter.observeHeld(held);
    f.cancel();
    const owners = f.host.exports;
    const original = owners.values().next().value;
    assert.ok(original);
    owners.clear();
    owners.add(new Promise<boolean>(() => {}));
    let touched = 0;
    Object.defineProperty(owners, 'size', { value: 1 });
    Object.defineProperty(owners, 'values', {
        value: () => {
            touched++;
            return new Set([original]).values();
        },
    });
    assert.throws(() => f.adapter.observeCancelAdmitted(held), /Raw native writer Promise changed/);
    assert.equal(f.host.exports, owners);
    assert.equal(touched, 0);
});
