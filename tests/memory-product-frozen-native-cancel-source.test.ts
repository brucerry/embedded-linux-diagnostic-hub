import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    checkFrozenNativeCancelSource,
    expectFrozenSelectedSerialScope,
} from './fixtures/memory-product-frozen-native-cancel-source';
import {
    frozenNativeCancelInventory,
    frozenNativeCancelAnchors,
} from './fixtures/memory-product-frozen-native-cancel-pins';

type Input = Parameters<typeof checkFrozenNativeCancelSource>[0];
const {
    sourceCommit,
    sourceTree,
    files: pins,
} = JSON.parse(frozenNativeCancelInventory) as {
    sourceCommit: string;
    sourceTree: string;
    files: { path: string; mode: '100644' }[];
};
const snapshot: Input = {
    sourceCommit,
    sourceTree,
    realm: 'source-only',
    inventory: Buffer.from(frozenNativeCancelInventory),
    anchors: Buffer.from(frozenNativeCancelAnchors),
    files: pins.map(({ path, mode }) => ({ path, mode, bytes: readFileSync(path) })),
};
const error = /Frozen Cancel source-only profile mismatch/;
const one = (name: string) => {
    const index = snapshot.files.findIndex((f) => f.path === name);
    assert.notEqual(index, -1);
    return index;
};
const substitute = (index: number, row: Input['files'][number]): Input => ({
    ...snapshot,
    files: snapshot.files.map((item, n) => (n === index ? row : item)),
});

test('exact frozen source subset and anchors match, returning no record or authority', () => {
    assert.equal(snapshot.files.length, 65);
    assert.equal(checkFrozenNativeCancelSource(snapshot), undefined);
});
test('no profile fallback, undeclared authority or self-consistent alternate manifest', () => {
    assert.throws(
        () => checkFrozenNativeCancelSource({ ...snapshot, sourceCommit: 'e9bb9bc' }),
        error,
    );
    assert.throws(
        () => checkFrozenNativeCancelSource({ ...snapshot, sourceTree: '0'.repeat(40) }),
        error,
    );
    assert.throws(
        () => checkFrozenNativeCancelSource({ ...snapshot, releaseAcceptance: true } as Input),
        error,
    );
    assert.throws(
        () =>
            checkFrozenNativeCancelSource({
                ...snapshot,
                inventory: Buffer.from(
                    frozenNativeCancelInventory.replace(
                        '"nativeAdmission":false',
                        '"nativeAdmission":true',
                    ),
                ),
            }),
        error,
    );
    assert.throws(
        () =>
            checkFrozenNativeCancelSource({
                ...snapshot,
                anchors: Buffer.from(
                    frozenNativeCancelAnchors.replace('window-all-closed', 'will-quit'),
                ),
            }),
        error,
    );
    assert.throws(
        () =>
            checkFrozenNativeCancelSource({
                ...snapshot,
                anchors: Buffer.concat([snapshot.anchors, Buffer.of(10)]),
            }),
        error,
    );
});
test('missing, extra, duplicate, reordered, relabelled and nonregular sources refuse', () => {
    const [first, second, ...rest] = snapshot.files;
    assert.throws(
        () => checkFrozenNativeCancelSource({ ...snapshot, files: snapshot.files.slice(1) }),
        error,
    );
    assert.throws(
        () => checkFrozenNativeCancelSource({ ...snapshot, files: [first, ...snapshot.files] }),
        error,
    );
    assert.throws(
        () => checkFrozenNativeCancelSource({ ...snapshot, files: [first, first, ...rest] }),
        error,
    );
    assert.throws(
        () => checkFrozenNativeCancelSource({ ...snapshot, files: [second, first, ...rest] }),
        error,
    );
    assert.throws(
        () => checkFrozenNativeCancelSource(substitute(0, { ...first, path: '../' + first.path })),
        error,
    );
    assert.throws(
        () =>
            checkFrozenNativeCancelSource(substitute(0, { ...first, mode: '120000' as '100644' })),
        error,
    );
    const sparse = [...snapshot.files];
    delete sparse[0];
    assert.throws(() => checkFrozenNativeCancelSource({ ...snapshot, files: sparse }), error);
    const accessor = { ...first };
    let invoked = false;
    Object.defineProperty(accessor, 'bytes', {
        get() {
            invoked = true;
            return first.bytes;
        },
    });
    assert.throws(() => checkFrozenNativeCancelSource(substitute(0, accessor)), error);
    assert.equal(invoked, false);
});
test('same route filename with historical, same-sized changed or duplicate anchors refuses', () => {
    const n = one('electron/main.ts'),
        main = snapshot.files[n];
    const old = snapshot.files[one('tests/fixtures/memory-product-e9-main.txt')];
    assert.throws(
        () => checkFrozenNativeCancelSource(substitute(n, { ...main, bytes: old.bytes })),
        error,
    );
    const bytes = Buffer.from(main.bytes);
    bytes[0] ^= 1;
    assert.throws(() => checkFrozenNativeCancelSource(substitute(n, { ...main, bytes })), error);
    assert.throws(
        () =>
            checkFrozenNativeCancelSource(
                substitute(n, {
                    ...main,
                    bytes: Buffer.concat([
                        main.bytes,
                        Buffer.from("app.on('window-all-closed', () => app.quit());"),
                    ]),
                }),
            ),
        error,
    );
});
test('the new case requires the exact selected Serial IDs scope, not a run or broader filter', () => {
    const id = '12345678-1234-4234-9234-123456789012';
    const scope = { ids: [id], title: 'Selected Serial captures' };
    assert.equal(expectFrozenSelectedSerialScope(scope, id), undefined);
    for (const prop of [
        { ...scope, runId: 'unrelated' },
        { ...scope, runId: undefined },
        { ...scope, filter: undefined },
        { ...scope, filter: { transport: 'serial' } },
        { ...scope, ids: [id, id] },
        { ...scope, ids: ['12345678-1234-4234-9234-123456789013'] },
        { ...scope, title: 'Selected SSH captures' },
        { ids: [id] },
        { title: scope.title, ids: new Proxy([id], {}) },
    ])
        assert.throws(() => expectFrozenSelectedSerialScope(prop, id), error);
});
