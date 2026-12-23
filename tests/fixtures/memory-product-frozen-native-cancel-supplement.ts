import { createHash } from 'node:crypto';
import { types } from 'node:util';
import { checkFrozenNativeCancelSource } from './memory-product-frozen-native-cancel-source';
import { frozenNativeCancelInventory, frozenNativeCancelAnchors } from './memory-product-frozen-native-cancel-pins';

type Base = Parameters<typeof checkFrozenNativeCancelSource>[0];
type Layer = 'runtime-add' | 'typecheck-only-add';
type Pin = { path: string; mode: '100644'; bytes: number; blob: string; sha256: string; layer: Layer };
type Snapshot = {
    path: string;
    mode: '100644';
    layer: Layer;
    bytes: Buffer;
    readback: Buffer;
};
type Supplement = {
    base: Base;
    sourceCommit: string;
    sourceTree: string;
    realm: 'source-only';
    inventory: Buffer;
    files: readonly Snapshot[];
};
const sourceCommit = '25940ec4a53b9fc16b681b75ffb31ee156298476';
const sourceTree = '4f59db3c83e58009c4d5c0c2b70ae149ddb7e5a9';
const inventorySha = 'b82515c2acd60a328b6d369fda9b407c424a3a5239e14cfbeb762d0e1a350988';
export const frozenNativeCancelSupplementInventory = "[{\"path\":\"electron/capture-catalog.ts\",\"mode\":\"100644\",\"bytes\":3181,\"blob\":\"322762596aa4efbb6ff773cb4497bf14a8a357e5\",\"sha256\":\"e8ac3e8cba3c4643399f9a1df3b7c95fe602e2dbff9a2fe24c4481c366e1175f\",\"layer\":\"runtime-add\"},{\"path\":\"electron/physical-fs.ts\",\"mode\":\"100644\",\"bytes\":677,\"blob\":\"79d931b1f80e2e4392857f8f5af0301c2e26e2d3\",\"sha256\":\"ca6918302148d1c6a7f17a072b1aad7610d7addcaa57089f1759c58365d02dd1\",\"layer\":\"runtime-add\"},{\"path\":\"shared/automation-result.ts\",\"mode\":\"100644\",\"bytes\":6102,\"blob\":\"76480af09dec6191ce20b1436c6f1d9f73527b9b\",\"sha256\":\"7299b32a5232ac8d145ef7dfd2aceeca49c1e1e2996281b150357ae86ad71d17\",\"layer\":\"runtime-add\"},{\"path\":\"shared/automation-stream.ts\",\"mode\":\"100644\",\"bytes\":1917,\"blob\":\"51c26c922d86b352383b328aa40c62e2ead35dbb\",\"sha256\":\"ec7f5d5817e6ce1ab75f584adf91d023cc0118bb06b5fcafc8ebd96c7430269f\",\"layer\":\"typecheck-only-add\"},{\"path\":\"shared/automation-time.ts\",\"mode\":\"100644\",\"bytes\":6068,\"blob\":\"4a521a4da8385b9f9522ec0c255751e67cf4bd3d\",\"sha256\":\"30c10d81a5b9561bb7542fd70ef9742a8f9ae8a80e95280e110a17b1ef13ab6f\",\"layer\":\"runtime-add\"},{\"path\":\"shared/automation.ts\",\"mode\":\"100644\",\"bytes\":21120,\"blob\":\"0cd19a36e23255e5f3dd6aec6cb8b5051f3f21a0\",\"sha256\":\"5175878105f4ae0d9e0eabc6ded2525a734beba21d726b681d17444c02617de4\",\"layer\":\"runtime-add\"},{\"path\":\"shared/console-journal.ts\",\"mode\":\"100644\",\"bytes\":20723,\"blob\":\"fe85c6b49025e33e111f552420fdee8b4d87498a\",\"sha256\":\"e07f9d57c27478eda40b9818d0a04b8b17ab6068747ff988b1e4d53565c8cbf9\",\"layer\":\"typecheck-only-add\"},{\"path\":\"shared/console-rpc.ts\",\"mode\":\"100644\",\"bytes\":6448,\"blob\":\"0e39240fd64cb38faaa74e27867b0d6b27b189c5\",\"sha256\":\"b24c43ddd12bea7d73591d45d6e9ad764c42284051d84ebd17f82170fd75c843\",\"layer\":\"typecheck-only-add\"},{\"path\":\"shared/console-storage.ts\",\"mode\":\"100644\",\"bytes\":17578,\"blob\":\"617d905418911d6e83d5a55cf4dafcba62417a36\",\"sha256\":\"8f4c67a9f6b934e4c2e7981fa4a3334e553b4de32671edb504847100a7b84788\",\"layer\":\"typecheck-only-add\"},{\"path\":\"shared/ssh-console.ts\",\"mode\":\"100644\",\"bytes\":5505,\"blob\":\"1774f5558839adc7d5180630aff2779a3f04398b\",\"sha256\":\"59a78da3e3d3942cdd0d044d2208436d50a6e7cff8f07e58f3c0871bebaa0e9c\",\"layer\":\"runtime-add\"},{\"path\":\"shared/ssh-stream-rpc.ts\",\"mode\":\"100644\",\"bytes\":7983,\"blob\":\"c45ebf7449b996a134e59f4891a71a0c38bc4bf1\",\"sha256\":\"f67bd4fd653fefea35bfec32452c7de92cbba37ed732eee5b6e366b4cb0e97d2\",\"layer\":\"typecheck-only-add\"}]\n";
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const git = (bytes: Uint8Array) =>
    createHash('sha1').update('blob ' + bytes.byteLength + '\0').update(bytes).digest('hex');
const fail = (): never => { throw Error('Frozen Cancel supplemental source mismatch.'); };
if (sha(Buffer.from(frozenNativeCancelSupplementInventory, 'utf8')) !== inventorySha) fail();
const pins = Object.freeze((JSON.parse(frozenNativeCancelSupplementInventory) as Pin[])
    .map((row) => Object.freeze(row)));
export const frozenNativeCancelSupplementPaths = Object.freeze(pins.map((row) => row.path));
const row = (input: unknown, keys: readonly string[]): Record<string, unknown> => {
    if (!input || typeof input !== 'object' || types.isProxy(input) ||
        Object.getPrototypeOf(input) !== Object.prototype) return fail();
    const descriptors = Object.getOwnPropertyDescriptors(input);
    const own = Reflect.ownKeys(descriptors);
    if (own.length !== keys.length ||
        keys.some((key) => !Object.hasOwn(descriptors, key) || !Object.hasOwn(descriptors[key], 'value')))
        return fail();
    return Object.fromEntries(keys.map((key) => [key, descriptors[key].value]));
};
const dense = (input: unknown, count: number): unknown[] => {
    if (!Array.isArray(input) || types.isProxy(input) ||
        Object.getPrototypeOf(input) !== Array.prototype || input.length !== count ||
        Reflect.ownKeys(input).length !== count + 1) return fail();
    return Array.from({ length: count }, (_, i) => {
        const descriptor = Object.getOwnPropertyDescriptor(input, i);
        if (!descriptor || !Object.hasOwn(descriptor, 'value')) return fail();
        return descriptor.value;
    });
};
const typed = Object.getPrototypeOf(Uint8Array.prototype);
const getter = (name: string): (() => unknown) => {
    const method = Object.getOwnPropertyDescriptor(typed, name)?.get;
    if (typeof method !== 'function') return fail();
    return method;
};
const bufferGetter = getter('buffer'), offsetGetter = getter('byteOffset'), lengthGetter = getter('byteLength');
const resizableGetter = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'resizable')?.get;
function exactView(raw: unknown, size: number) {
    if (!raw || typeof raw !== 'object' || types.isProxy(raw) ||
        !Buffer.isBuffer(raw) || Object.getPrototypeOf(raw) !== Buffer.prototype) return fail();
    const buffer = Reflect.apply(bufferGetter, raw, []);
    const offset = Reflect.apply(offsetGetter, raw, []);
    const actual = Reflect.apply(lengthGetter, raw, []);
    if (!types.isArrayBuffer(buffer) || types.isSharedArrayBuffer(buffer) ||
        (resizableGetter && Reflect.apply(resizableGetter, buffer, [])) ||
        typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0 ||
        actual !== size || Reflect.ownKeys(raw).length !== size) return fail();
    return { buffer, offset, size, view: new Uint8Array(buffer, offset, size) };
}
type View = ReturnType<typeof exactView>;
function uniqueView(raw: unknown, size: number, ledger: View[]) {
    const current = exactView(raw, size);
    if (ledger.some((previous) => previous.buffer === current.buffer &&
        previous.offset < current.offset + current.size &&
        current.offset < previous.offset + previous.size)) return fail();
    ledger.push(current);
    return current;
}
const originalInventorySha = '5b80d19343589618db734b5d8da689091478df99e1f55b94e9407cc1d585dfd0';
const originalAnchorsSha = '6c4f3ca404620c4e44f70317abab2bb559dc7ad4c4ef10fdeecda773986155c7';
/** Harden only this combined source-only call; do not alter the original A3 contract. */
function guardOriginalBase(base: Base, ledger: View[]) {
    const input = row(base, ['sourceCommit', 'sourceTree', 'realm', 'inventory', 'anchors', 'files']);
    if (input.sourceCommit !== sourceCommit || input.sourceTree !== sourceTree ||
        input.realm !== 'source-only') return fail();
    const canonical = Buffer.from(frozenNativeCancelInventory, 'utf8'),
        anchors = Buffer.from(frozenNativeCancelAnchors, 'utf8');
    if (sha(canonical) !== originalInventorySha || sha(anchors) !== originalAnchorsSha)
        return fail();
    // Check exact canonical originals through intrinsic views before A3 can
    // consult Buffer.length/byteLength or hash a possibly shared source.
    const inventory = uniqueView(input.inventory, canonical.length, ledger);
    const anchor = uniqueView(input.anchors, anchors.length, ledger);
    if (!Buffer.from(inventory.view).equals(canonical) || !Buffer.from(anchor.view).equals(anchors))
        return fail();
    const expected = (JSON.parse(frozenNativeCancelInventory) as { files: unknown[] }).files;
    const wanted = dense(expected, 65);
    const files = dense(input.files, 65);
    for (let i = 0; i < wanted.length; i++) {
        const pin = row(wanted[i], ['path', 'mode', 'bytes', 'blob', 'sha256']);
        const file = row(files[i], ['path', 'mode', 'bytes']);
        if (file.path !== pin.path || pin.mode !== '100644' || file.mode !== pin.mode ||
            typeof pin.bytes !== 'number' || !Number.isSafeInteger(pin.bytes) ||
            pin.bytes < 1 || pin.bytes > 512_000) return fail();
        uniqueView(file.bytes, pin.bytes, ledger);
    }
}
const frozenBytes = (view: Uint8Array, pin: Pin): Buffer => {
    const bytes = Buffer.from(view);
    if (bytes.length !== pin.bytes || sha(bytes) !== pin.sha256 || git(bytes) !== pin.blob)
        return fail();
    let text: string;
    try {
        text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch { return fail(); }
    if (!Buffer.from(text, 'utf8').equals(bytes)) return fail();
    return bytes;
};

/**
 * Dormant, scoped source-only consumer. The independently selected provider
 * must establish actual source-tree/mode and physical named/held-file readback
 * separately. This checks two byte snapshots, not their acquisition or physical
 * identity; different memory views do not attest independent reads. No reads,
 * imports from product, code execution, admission flags or runtime authority.
 */
export function checkFrozenNativeCancelSupplement(
    profile: 'frozen-v060-25940ec-results-cancel',
    base: Base,
    supplement: Supplement,
): void {
    if (profile !== 'frozen-v060-25940ec-results-cancel') return fail();
    const ledger: View[] = [];
    guardOriginalBase(base, ledger);
    checkFrozenNativeCancelSource(base);
    const input = row(supplement, ['base', 'sourceCommit', 'sourceTree', 'realm', 'inventory', 'files']);
    if (input.base !== base || input.sourceCommit !== sourceCommit || input.sourceTree !== sourceTree ||
        input.realm !== 'source-only') return fail();
    const canonical = Buffer.from(frozenNativeCancelSupplementInventory, 'utf8');
    const inv = uniqueView(input.inventory, canonical.length, ledger);
    if (!Buffer.from(inv.view).equals(canonical) || sha(Buffer.from(inv.view)) !== inventorySha)
        return fail();
    const selected = dense(input.files, pins.length);
    for (let i = 0; i < pins.length; i++) {
        const pin = pins[i];
        const file = row(selected[i], ['path', 'mode', 'layer', 'bytes', 'readback']);
        if (file.path !== pin.path || file.mode !== pin.mode || file.layer !== pin.layer ||
            file.bytes === file.readback) return fail();
        const first = uniqueView(file.bytes, pin.bytes, ledger),
            second = uniqueView(file.readback, pin.bytes, ledger);
        const bytes = frozenBytes(first.view, pin), readback = frozenBytes(second.view, pin);
        if (!bytes.equals(readback) || !Buffer.from(first.view).equals(bytes) ||
            !Buffer.from(second.view).equals(readback)) return fail();
    }
}
