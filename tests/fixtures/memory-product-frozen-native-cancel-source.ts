import { createHash } from 'node:crypto';
import { types } from 'node:util';

const sourceCommit = '25940ec4a53b9fc16b681b75ffb31ee156298476';
const sourceTree = '4f59db3c83e58009c4d5c0c2b70ae149ddb7e5a9';
const inventoryHash = '5b80d19343589618db734b5d8da689091478df99e1f55b94e9407cc1d585dfd0';
const schema = 'diagnostic-hub-native-results-cancel-reviewed-source-subset-proposal-v1';
const anchorHash = '6c4f3ca404620c4e44f70317abab2bb559dc7ad4c4ef10fdeecda773986155c7';
const count = 65;
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const fail = () => {
    throw Error('Frozen Cancel source-only profile mismatch.');
};
const rows = (input: unknown, keys: readonly string[]): Record<string, unknown> => {
    if (
        !input ||
        typeof input !== 'object' ||
        types.isProxy(input) ||
        Object.getPrototypeOf(input) !== Object.prototype
    )
        return fail();
    const fields = Object.getOwnPropertyDescriptors(input);
    const names = Reflect.ownKeys(fields);
    if (
        names.length !== keys.length ||
        keys.some((key) => !Object.hasOwn(fields, key) || !Object.hasOwn(fields[key], 'value'))
    )
        return fail();
    return Object.fromEntries(keys.map((key) => [key, fields[key].value]));
};
const dense = (input: unknown, length: number): unknown[] => {
    if (
        !Array.isArray(input) ||
        types.isProxy(input) ||
        Object.getPrototypeOf(input) !== Array.prototype ||
        input.length !== length ||
        Reflect.ownKeys(input).length !== length + 1
    )
        return fail();
    return Array.from({ length }, (_, n) => {
        const d = Object.getOwnPropertyDescriptor(input, n);
        if (!d || !Object.hasOwn(d, 'value')) return fail();
        return d.value;
    });
};
const utf8 = (value: Uint8Array) =>
    new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(value);
const checkedJson = (raw: unknown, pin: string, max: number): unknown => {
    if (
        !(raw instanceof Buffer) ||
        types.isProxy(raw) ||
        !Buffer.isBuffer(raw) ||
        raw.byteLength < 1 ||
        raw.byteLength > max ||
        sha(raw) !== pin
    )
        return fail();
    return JSON.parse(utf8(raw));
};
const pathRx = /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+$/u;
const sha256Rx = /^[a-f0-9]{64}$/u;
const blobRx = /^[a-f0-9]{40}$/u;
const anchorNames = [
    'captureOpen',
    'captureCloseE9',
    'captureCloseFrozen',
    'windowClose',
    'routerAndChannel',
    'awaitDispatch',
] as const;

type Pin = { path: string; mode: '100644'; bytes: number; blob: string; sha256: string };
type Snapshot = { path: string; mode: '100644'; bytes: Buffer };
type Evidence = {
    sourceCommit: string;
    sourceTree: string;
    realm: 'source-only';
    inventory: Buffer;
    anchors: Buffer;
    files: readonly Snapshot[];
};

/**
 * Compare a bounded in-memory source snapshot. This does not read a filesystem,
 * attest physical file identity, authorize native activity, or create evidence.
 */
export function checkFrozenNativeCancelSource(input: Evidence): void {
    const v = rows(input, ['sourceCommit', 'sourceTree', 'realm', 'inventory', 'anchors', 'files']);
    if (v.sourceCommit !== sourceCommit || v.sourceTree !== sourceTree || v.realm !== 'source-only')
        return fail();
    const i = rows(checkedJson(v.inventory, inventoryHash, 32_768), [
        'schema',
        'sourceCommit',
        'sourceTree',
        'realm',
        'scope',
        'completeDependencyClosure',
        'nativeAdmission',
        'runtimeAttestation',
        'releaseAcceptance',
        'files',
    ]);
    if (
        i.schema !== schema ||
        i.sourceCommit !== sourceCommit ||
        i.sourceTree !== sourceTree ||
        i.realm !== 'source-only' ||
        i.scope !== 'complete-for-listed-targets-only' ||
        i.completeDependencyClosure !== false ||
        i.nativeAdmission !== false ||
        i.runtimeAttestation !== false ||
        i.releaseAcceptance !== false
    )
        return fail();
    const anchors = rows(checkedJson(v.anchors, anchorHash, 4096), anchorNames);
    const staged = dense(v.files, count),
        trusted = dense(i.files, count);
    let previous = '';
    let frozen: string | undefined, e9: string | undefined;
    for (let n = 0; n < count; n++) {
        const p = rows(trusted[n], ['path', 'mode', 'bytes', 'blob', 'sha256']) as Pin;
        const s = rows(staged[n], ['path', 'mode', 'bytes']) as Snapshot;
        if (
            typeof p.path !== 'string' ||
            !pathRx.test(p.path) ||
            p.path <= previous ||
            p.path !== s.path ||
            p.mode !== '100644' ||
            s.mode !== p.mode ||
            !Number.isSafeInteger(p.bytes) ||
            p.bytes < 1 ||
            p.bytes > 512_000 ||
            types.isProxy(s.bytes) ||
            !Buffer.isBuffer(s.bytes) ||
            s.bytes.length !== p.bytes ||
            !sha256Rx.test(p.sha256) ||
            !blobRx.test(p.blob) ||
            sha(s.bytes) !== p.sha256 ||
            createHash('sha1')
                .update('blob ' + p.bytes + '\0')
                .update(s.bytes)
                .digest('hex') !== p.blob
        )
            return fail();
        previous = p.path;
        if (p.path === 'electron/main.ts') frozen = utf8(s.bytes);
        if (p.path === 'tests/fixtures/memory-product-e9-main.txt') e9 = utf8(s.bytes);
    }
    if (frozen === undefined || e9 === undefined) return fail();
    const expected = [
        [1, 1],
        [1, 0],
        [0, 1],
        [1, 1],
        [0, 1],
        [0, 1],
    ];
    for (let n = 0; n < anchorNames.length; n++) {
        const anchor = anchors[anchorNames[n]];
        if (
            typeof anchor !== 'string' ||
            !anchor ||
            e9.split(anchor).length !== expected[n][0] + 1 ||
            frozen.split(anchor).length !== expected[n][1] + 1
        )
            return fail();
    }
    const order = [
        'captureOpen',
        'captureCloseFrozen',
        'routerAndChannel',
        'awaitDispatch',
        'windowClose',
    ];
    if (
        order.some(
            (key, n) =>
                n > 0 &&
                frozen.indexOf(anchors[key] as string) <=
                    frozen.indexOf(anchors[order[n - 1]] as string),
        )
    )
        return fail();
}

/** The actual Serial Results UI adds a fixed title, but no other scope selector. */
export function expectFrozenSelectedSerialScope(scope: unknown, selectedId: string): void {
    const v = rows(scope, ['ids', 'title']);
    if (
        typeof selectedId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
            selectedId,
        ) ||
        dense(v.ids, 1)[0] !== selectedId ||
        v.title !== 'Selected Serial captures'
    )
        return fail();
}
