import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createFrozenCancelProducer } from './fixtures/memory-product-frozen-native-cancel-producer';
import { prepareFrozenCancelTapTransform } from './fixtures/memory-product-frozen-native-cancel-tap-transform';
import {
    frozenNativeCancelInventory,
    frozenNativeCancelAnchors,
} from './fixtures/memory-product-frozen-native-cancel-pins';

type Input = Parameters<typeof prepareFrozenCancelTapTransform>[1];
const meta = JSON.parse(frozenNativeCancelInventory) as {
    sourceCommit: string;
    sourceTree: string;
    files: { path: string; mode: '100644' }[];
};
const source: Input = {
    sourceCommit: meta.sourceCommit,
    sourceTree: meta.sourceTree,
    realm: 'source-only',
    inventory: Buffer.from(frozenNativeCancelInventory),
    anchors: Buffer.from(frozenNativeCancelAnchors),
    files: meta.files.map(({ path, mode }) => ({ path, mode, bytes: readFileSync(path) })),
};
const profile = 'frozen-v060-25940ec-results-cancel' as const;
const captureId = '12345678-1234-4234-9234-123456789012';
const scope = { ids: [captureId], title: 'Selected Serial captures' };
const hostPath = 'electron/capture-host.ts',
    workerPath = 'tests/fixtures/memory-product-worker-faults.ts';
const raw = (path: string) => {
    const row = source.files.find((value) => value.path === path);
    assert.ok(row);
    return row.bytes;
};

function fixture() {
    const host = {},
        store = {},
        iterator = {},
        fault = {};
    const writer = new Promise<boolean>(() => {});
    const maker = createFrozenCancelProducer();
    const review = maker.bind({ host, store, captureId });
    return { host, store, iterator, fault, writer, maker, review };
}

test('frozen tap transform admits only pinned whole-source preimages and the explicit non-e9 profile', () => {
    const transform = prepareFrozenCancelTapTransform(profile, source);
    assert.throws(() =>
        prepareFrozenCancelTapTransform('current-e9bb9bc' as typeof profile, source),
    );
    assert.throws(() =>
        prepareFrozenCancelTapTransform(profile, { ...source, sourceTree: '0'.repeat(40) }),
    );
    assert.throws(() => transform('electron/main.ts', raw('electron/main.ts')));
    assert.throws(() => transform(hostPath, raw(workerPath)));
    const rawChanged = Buffer.from(raw(hostPath));
    rawChanged[0] ^= 1;
    assert.throws(() => transform(hostPath, rawChanged));
    assert.throws(() => transform(workerPath, Buffer.concat([raw(workerPath), Buffer.of(10)])));
});
test('private transformed host and worker only tap original operations, and preserve original return and fault controls', () => {
    const transform = prepareFrozenCancelTapTransform(profile, source);
    const host = transform(hostPath, raw(hostPath));
    const worker = transform(workerPath, raw(workerPath));
    assert.equal(host.match(/\.save\(format, scope, signal\)/gu)?.length, 1);
    assert.match(
        host,
        /const pending = this\.save\(format, scope, signal\);\n            __hubPrivateFrozenCancelProducer\.rawWriter\(this, scope, pending\);\n            return pending;/u,
    );
    assert.match(host, /return this\.ownedResultsExport\.cancel\(owner, id\);/u);
    assert.match(
        worker,
        /const iterator = read\.call\(this, id\);\n                for await \(const item of iterator\)/u,
    );
    assert.match(
        worker,
        /current\.release = resolve;\n                            heldIterator = iterator;\n                            __hubPrivateFrozenCancelProducer\.heldRead\(this, id, iterator, current\);/u,
    );
    assert.match(
        worker,
        /fault\.release\(\);\n        __hubPrivateFrozenCancelProducer\.releasedRead\(fault\);/u,
    );
    assert.match(
        worker,
        /activeReads--;\n                if \(heldIterator !== undefined\) __hubPrivateFrozenCancelProducer\.retiredRead\(this, heldIterator\);/u,
    );
    assert.equal(worker.match(/fault\.release\(\)/gu)?.length, 1);
    assert.doesNotMatch(host + worker, /globalThis|ipcMain|app\.quit|process\.kill|webContents/u);
});
test('same opaque lease survives the actual producer phases without issuing authority', () => {
    const f = fixture();
    assert.deepEqual(f.review.readWitness(), { state: 'idle', token: null });
    assert.equal(f.review.writerMatches(f.writer), false);
    assert.equal(f.maker.rawWriter(f.host, scope, f.writer), undefined);
    assert.equal(f.review.writerMatches(f.writer), true);
    assert.equal(f.review.writerMatches(Promise.resolve(false)), false);
    assert.equal(f.maker.heldRead(f.store, captureId, f.iterator, f.fault), undefined);
    const held = f.review.readWitness();
    assert.equal(held.state, 'held');
    assert.ok(
        held.token && Object.getPrototypeOf(held.token) === null && Object.isFrozen(held.token),
    );
    assert.deepEqual(Reflect.ownKeys(held.token), []);
    assert.equal(f.maker.releasedRead(f.fault), undefined);
    assert.equal(f.review.readWitness().token, held.token);
    assert.equal(f.review.readWitness().state, 'released');
    f.maker.retiredRead(f.store, {});
    assert.equal(f.review.readWitness().state, 'released');
    assert.equal(f.maker.retiredRead(f.store, f.iterator), undefined);
    assert.equal(f.review.readWitness().state, 'retired');
    assert.equal(f.review.readWitness().token, held.token);
    assert.throws(() => f.maker.bind({ host: f.host, store: f.store, captureId }));
    assert.deepEqual(Object.keys(f.review).sort(), ['readWitness', 'writerMatches']);
});
test('nonselected, duplicate, foreign and out-of-order taps refuse without changing the original calls', () => {
    const bad = [
        (f: ReturnType<typeof fixture>) => f.maker.rawWriter({}, scope, f.writer),
        (f: ReturnType<typeof fixture>) =>
            f.maker.rawWriter(f.host, { ...scope, runId: 'unexpected' }, f.writer),
        (f: ReturnType<typeof fixture>) => {
            f.maker.rawWriter(f.host, scope, f.writer);
            f.maker.rawWriter(f.host, scope, f.writer);
        },
        (f: ReturnType<typeof fixture>) =>
            f.maker.heldRead(f.store, captureId, f.iterator, f.fault),
        (f: ReturnType<typeof fixture>) => {
            f.maker.rawWriter(f.host, scope, f.writer);
            f.maker.heldRead({}, captureId, f.iterator, f.fault);
        },
        (f: ReturnType<typeof fixture>) => {
            f.maker.rawWriter(f.host, scope, f.writer);
            f.maker.heldRead(f.store, '12345678-1234-4234-9234-123456789013', f.iterator, f.fault);
        },
        (f: ReturnType<typeof fixture>) => {
            f.maker.rawWriter(f.host, scope, f.writer);
            f.maker.heldRead(f.store, captureId, f.iterator, f.fault);
            f.maker.releasedRead({});
        },
        (f: ReturnType<typeof fixture>) => {
            f.maker.rawWriter(f.host, scope, f.writer);
            f.maker.heldRead(f.store, captureId, f.iterator, f.fault);
            f.maker.retiredRead(f.store, f.iterator);
        },
        (f: ReturnType<typeof fixture>) => {
            f.maker.rawWriter(f.host, scope, f.writer);
            f.maker.heldRead(f.store, captureId, f.iterator, f.fault);
            f.maker.releasedRead(f.fault);
            f.maker.retiredRead({}, f.iterator);
        },
    ];
    for (const operation of bad) {
        const f = fixture();
        assert.doesNotThrow(() => operation(f));
        assert.deepEqual(f.review.readWitness(), { state: 'refused', token: null });
        assert.equal(f.review.writerMatches(f.writer), false);
    }
});
