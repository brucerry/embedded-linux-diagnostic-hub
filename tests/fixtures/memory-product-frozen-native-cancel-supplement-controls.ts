import assert from 'node:assert/strict';
import { checkFrozenNativeCancelSource } from './memory-product-frozen-native-cancel-source';
import {
    checkFrozenNativeCancelSupplement,
    frozenNativeCancelSupplementInventory,
    frozenNativeCancelSupplementPaths,
} from './memory-product-frozen-native-cancel-supplement';

type Base = Parameters<typeof checkFrozenNativeCancelSupplement>[1];
type Supplement = Parameters<typeof checkFrozenNativeCancelSupplement>[2];
const profile = 'frozen-v060-25940ec-results-cancel' as const;

/** Pure controls over supplied source snapshots only. Does not open files or register a test. */
export function runFrozenNativeCancelSupplementControls(base: Base, selected: Supplement): number {
    let passed = 0;
    const check = (input: Supplement) => checkFrozenNativeCancelSupplement(profile, base, input);
    const reject = (input: Supplement) => { assert.throws(() => check(input)); passed++; };
    check(selected);
    passed++;
    assert.equal(selected.inventory.toString('utf8'), frozenNativeCancelSupplementInventory);
    assert.deepEqual(selected.files.map((f) => f.path), frozenNativeCancelSupplementPaths);
    assert.throws(() => checkFrozenNativeCancelSupplement('current-e9bb9bc' as typeof profile, base, selected));
    passed++;
    reject({ ...selected, base: { ...base } });
    reject({ ...selected, sourceCommit: '0'.repeat(40) });
    reject({ ...selected, sourceTree: '0'.repeat(40) });
    reject({ ...selected, realm: 'runtime' as 'source-only' });
    reject({ ...selected, physical: true } as Supplement);
    reject({ ...selected, inventory: Buffer.from(frozenNativeCancelSupplementInventory.trimEnd()) });
    reject({ ...selected, inventory: Buffer.from(frozenNativeCancelSupplementInventory.replace('runtime-add', 'typecheck-only-add')) });
    const files = selected.files;
    const first = files[0];
    reject({ ...selected, files: files.slice(1) });
    reject({ ...selected, files: [...files, first] });
    reject({ ...selected, files: [files[1], first, ...files.slice(2)] });
    reject({ ...selected, files: [first, first, ...files.slice(2)] });
    const sparse = files.slice(); assert.equal(Reflect.deleteProperty(sparse, 0), true);
    reject({ ...selected, files: sparse });
    const arrayAlias = Object.assign(files.slice(), { hidden: true });
    reject({ ...selected, files: arrayAlias });
    const change = (field: object) => reject({ ...selected, files: [{ ...first, ...field }, ...files.slice(1)] });
    change({ path: './' + first.path });
    change({ path: first.path.replace('/', '\\') });
    change({ path: first.path.toUpperCase() });
    change({ path: 'electron/../' + first.path });
    change({ mode: '100755' });
    change({ mode: '120000' });
    change({ layer: first.layer === 'runtime-add' ? 'typecheck-only-add' : 'runtime-add' });
    change({ physicalReadback: true });
    const changed = Buffer.from(first.bytes); changed[0] ^= 1;
    change({ bytes: changed });
    const stale = Buffer.from(first.readback); stale[0] ^= 1;
    change({ readback: stale });
    change({ bytes: first.bytes.subarray(1) });
    change({ bytes: new Uint8Array(first.bytes) });
    change({ readback: first.bytes });
    // Same bytes in two overlapping views must not masquerade as disjoint records.
    const aliased = Buffer.allocUnsafeSlow(first.bytes.length); first.bytes.copy(aliased);
    change({ bytes: aliased, readback: aliased.subarray() });
    const shared = Buffer.from(new SharedArrayBuffer(first.bytes.length)); first.bytes.copy(shared);
    change({ bytes: shared });
    const shadow = Buffer.from(first.bytes); Object.defineProperty(shadow, 'byteLength', { value: first.bytes.length });
    change({ bytes: shadow });
    change({ bytes: new Proxy(first.bytes, {}) });
    let accessed = false;
    const getter = { ...first };
    Object.defineProperty(getter, 'bytes', { get() { accessed = true; return first.bytes; } });
    reject({ ...selected, files: [getter, ...files.slice(1)] });
    assert.equal(accessed, false);
    // Independent provider attestation is not an input shape, option, or success flag.
    const forged = Object.assign(Object.create(null), selected) as Supplement;
    reject(forged);
    // The unchanged A3 byte checker is not itself a physical or hostile-view verifier.
    // Reject hostile original base views before calling it in this combined wrapper.
    const rejectOriginal = (candidate: Base) => {
        assert.throws(() => checkFrozenNativeCancelSupplement(profile, candidate,
            { ...selected, base: candidate }));
        passed++;
    };
    const baseFile = base.files[0];
    const changedOriginal = (bytes: Buffer): Base => ({
        ...base, files: [{ ...baseFile, bytes }, ...base.files.slice(1)],
    });
    const sharedCopy = (bytes: Buffer) => {
        const output = Buffer.from(new SharedArrayBuffer(bytes.length));
        bytes.copy(output);
        return output;
    };
    for (const candidate of [
        { ...base, inventory: sharedCopy(base.inventory) },
        { ...base, anchors: sharedCopy(base.anchors) },
        changedOriginal(sharedCopy(baseFile.bytes)),
    ]) {
        assert.doesNotThrow(() => checkFrozenNativeCancelSource(candidate));
        rejectOriginal(candidate);
    }
    for (const field of ['inventory', 'anchors', 'file'] as const) {
        const source = field === 'file' ? baseFile.bytes : base[field];
        const shadow = Buffer.from(source);
        let observedGetter = 0;
        Object.defineProperty(shadow, field === 'file' ? 'length' : 'byteLength', {
            get() { observedGetter++; return source.length; },
        });
        const candidate = field === 'file' ? changedOriginal(shadow) : { ...base, [field]: shadow };
        checkFrozenNativeCancelSource(candidate);
        assert.ok(observedGetter > 0);
        observedGetter = 0;
        rejectOriginal(candidate);
        assert.equal(observedGetter, 0);
    }
    const ownShadow = Buffer.from(baseFile.bytes);
    Object.defineProperty(ownShadow, 'length', { value: baseFile.bytes.length });
    rejectOriginal(changedOriginal(ownShadow));
    rejectOriginal(changedOriginal(new Proxy(baseFile.bytes, {})));
    const extraSymbol = Buffer.from(baseFile.bytes);
    Object.defineProperty(extraSymbol, Symbol('private'), { value: true });
    rejectOriginal(changedOriginal(extraSymbol));
    let baseGetter = false;
    const baseAccess = { ...base };
    Object.defineProperty(baseAccess, 'inventory', {
        get() { baseGetter = true; return base.inventory; },
    });
    rejectOriginal(baseAccess);
    assert.equal(baseGetter, false);
    let rowGetter = false;
    const baseRow = { ...baseFile };
    Object.defineProperty(baseRow, 'bytes', {
        get() { rowGetter = true; return baseFile.bytes; },
    });
    rejectOriginal({ ...base, files: [baseRow, ...base.files.slice(1)] });
    assert.equal(rowGetter, false);
    rejectOriginal(new Proxy(base, {}));
    rejectOriginal({ ...base, files: [new Proxy(baseFile, {}), ...base.files.slice(1)] });
    rejectOriginal({ ...base, files: [{ ...baseFile, path: './' + baseFile.path }, ...base.files.slice(1)] });
    rejectOriginal({ ...base, files: [{ ...baseFile, mode: '120000' as '100644' }, ...base.files.slice(1)] });
    const baseSparse = base.files.slice(); assert.equal(Reflect.deleteProperty(baseSparse, 0), true);
    rejectOriginal({ ...base, files: baseSparse });
    // Reject any overlapping memory view across the full base + supplement.
    const nextBase = base.files[1];
    const sharedView = Buffer.allocUnsafeSlow(Math.max(baseFile.bytes.length, nextBase.bytes.length));
    baseFile.bytes.copy(sharedView);
    rejectOriginal({ ...base, files: [
        { ...baseFile, bytes: sharedView.subarray(0, baseFile.bytes.length) },
        { ...nextBase, bytes: sharedView.subarray(0, nextBase.bytes.length) },
        ...base.files.slice(2),
    ] });
    const firstExtra = files[0];
    const combined = Buffer.allocUnsafeSlow(Math.max(baseFile.bytes.length, firstExtra.bytes.length));
    baseFile.bytes.copy(combined);
    const combinedBase = changedOriginal(combined.subarray(0, baseFile.bytes.length));
    assert.throws(() => checkFrozenNativeCancelSupplement(profile, combinedBase, {
        ...selected, base: combinedBase,
        files: [{ ...firstExtra, bytes: combined.subarray(0, firstExtra.bytes.length) }, ...files.slice(1)],
    }));
    passed++;
    // Legitimate disjoint views of one backing allocation remain acceptable.
    const allocation = Buffer.allocUnsafeSlow(base.inventory.length + base.anchors.length +
        base.files.reduce((total, entry) => total + entry.bytes.length, 0));
    let offset = 0;
    const disjoint = (value: Buffer) => {
        const view = allocation.subarray(offset, offset + value.length);
        value.copy(view);
        offset += value.length;
        return view;
    };
    const disjointBase = { ...base, inventory: disjoint(base.inventory), anchors: disjoint(base.anchors),
        files: base.files.map((entry) => ({ ...entry, bytes: disjoint(entry.bytes) })) };
    checkFrozenNativeCancelSupplement(profile, disjointBase, { ...selected, base: disjointBase });
    passed++;
    check(selected);
    passed++;
    return passed;
}
