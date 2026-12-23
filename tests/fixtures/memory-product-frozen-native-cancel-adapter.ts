import assert from 'node:assert/strict';
import { types } from 'node:util';
import {
    observeNativeCancel,
    assertNativeCancelState,
    type NativeCancelState,
} from './memory-product-native-cancel-observer';
import {
    checkFrozenNativeCancelSource,
    expectFrozenSelectedSerialScope,
} from './memory-product-frozen-native-cancel-source';

type Verdict = 'saved' | 'dismissed' | 'cancelled';
type OwnerState = 'idle' | 'active' | 'unresolved';
type FrameEvent = { senderFrame?: unknown };
type Router<Event extends FrameEvent> = {
    dispatch(event: Event, request: unknown): Promise<Verdict>;
    state(): OwnerState;
};
type Id = { dev: string; ino: string };
type Temp = Id & { name: string; kind: 'file'; physical: boolean; links: number };
type Physical = {
    parent: Id & { kind: 'directory'; physical: boolean; private: boolean };
    target: 'cancel-results.json';
    final: 'ENOENT';
    entries: readonly Temp[];
};
type OwnerHost = {
    readonly exports: Set<Promise<boolean>>;
    readonly legacyExports: Set<Promise<boolean>>;
    readonly ownedResultsExport: { status(): OwnerState };
};
type WorkloadObservation = Pick<
    NativeCancelState,
    'read' | 'activeReads' | 'saveInvoked' | 'downloads' | 'owners'
> & {
    physical: Physical;
    catalog: string;
    /** Private same-realm lease witness; never an ID, IPC field, or receipt. */
    readToken: object;
};
type ReadBaseline = { read: null; activeReads: 0; readToken: null };
const tmpName =
    /^\.diagnostic-hub-export-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.tmp$/u;
const u64 = (v: string, mayBeZero = false) =>
    typeof v === 'string' &&
    /^(0|[1-9][0-9]{0,19})$/u.test(v) &&
    BigInt(v) <= 18_446_744_073_709_551_615n &&
    (mayBeZero || v !== '0');
const id = ({ dev, ino }: Id) => {
    assert.ok(u64(dev, true) && u64(ino), 'Private physical identity unassessed.');
    return dev + ':' + ino;
};
const catalogSig = (hash: string) => typeof hash === 'string' && /^[a-f0-9]{64}$/u.test(hash);
const ownValue = (obj: object, key: string): unknown => {
    const prop = Object.getOwnPropertyDescriptor(obj, key);
    assert.ok(prop && Object.hasOwn(prop, 'value'), 'Unassessed native owner field.');
    return prop.value;
};
function checkPhysical(row: Physical, bound?: string): { parent: string; temp?: string } {
    assert.equal(row.parent.kind, 'directory');
    assert.equal(row.parent.physical, true);
    assert.equal(row.parent.private, true);
    assert.equal(row.target, 'cancel-results.json');
    assert.equal(row.final, 'ENOENT');
    const parent = id(row.parent);
    if (bound !== undefined) assert.ok(parent === bound, 'Private directory identity changed.');
    assert.ok(Array.isArray(row.entries) && row.entries.length <= 1);
    if (row.entries.length === 0) return { parent };
    const [file] = row.entries;
    assert.ok(tmpName.test(file.name));
    assert.equal(file.kind, 'file');
    assert.equal(file.physical, true);
    assert.equal(file.links, 1);
    assert.equal(file.dev, row.parent.dev);
    assert.notEqual(id(file), parent);
    return { parent, temp: file.name + ':' + id(file) };
}
// Fixed main-realm intrinsics: own properties on a genuine Set are not custody.
const apply = Reflect.apply;
const setPrototype = Set.prototype;
const sizeGetter = Object.getOwnPropertyDescriptor(setPrototype, 'size')?.get as () => unknown;
const setValues = setPrototype.values;
const setIteratorPrototype = Object.getPrototypeOf(apply(setValues, new Set(), []));
const setNext = Object.getOwnPropertyDescriptor(setIteratorPrototype, 'next')
    ?.value as () => IteratorResult<unknown>;
assert.equal(typeof sizeGetter, 'function');
assert.equal(typeof setNext, 'function');
function intrinsicSetSize(set: Set<unknown>) {
    const size = apply(sizeGetter, set, []);
    assert.ok(typeof size === 'number' && Number.isSafeInteger(size) && size >= 0);
    return size;
}
function intrinsicSingletonWriter(set: Set<unknown>): Promise<boolean> {
    const iterator = apply(setValues, set, []);
    const entry = apply(setNext, iterator, []);
    assert.ok(
        entry.done === false && types.isPromise(entry.value),
        'Raw native writer Promise missing.',
    );
    assert.equal(apply(setNext, iterator, []).done, true);
    return entry.value as Promise<boolean>;
}
function readOwners(host: OwnerHost) {
    const exports = ownValue(host, 'exports');
    const legacy = ownValue(host, 'legacyExports');
    const owner = ownValue(host, 'ownedResultsExport');
    assert.ok(types.isSet(exports) && types.isSet(legacy) && exports !== legacy);
    assert.equal(Object.getPrototypeOf(exports), setPrototype);
    assert.equal(Object.getPrototypeOf(legacy), setPrototype);
    assert.ok(owner && typeof owner === 'object');
    const status = ownValue(owner, 'status');
    assert.equal(typeof status, 'function');
    const owned = (status as OwnerHost['ownedResultsExport']['status']).call(owner);
    assert.ok(['idle', 'active', 'unresolved'].includes(owned));
    const raw = intrinsicSetSize(exports);
    const only = raw === 1 ? intrinsicSingletonWriter(exports) : undefined;
    return {
        raw,
        legacy: intrinsicSetSize(legacy),
        owned,
        rawSet: exports,
        legacySet: legacy,
        registry: owner,
        only,
    };
}

/**
 * Prototype for an isolated fixture. No loader calls it, and it launches nothing.
 * Observation inputs are assertions by mock ports, not attested native evidence.
 */
export function prepareFrozenNativeCancelAdapter(
    source: Parameters<typeof checkFrozenNativeCancelSource>[0],
    selection: { captureId: string; catalog: string; lifetime: object },
    initial: Physical,
) {
    checkFrozenNativeCancelSource(source);
    const { captureId, catalog, lifetime } = selection;
    expectFrozenSelectedSerialScope(
        { ids: [captureId], title: 'Selected Serial captures' },
        captureId,
    );
    assert.ok(catalogSig(catalog));
    assert.ok(lifetime && typeof lifetime === 'object');
    const before = checkPhysical(initial);
    assert.ok(before.temp === undefined, 'Unexpected private staging file at baseline.');
    let used = false;
    return {
        attach<Event extends FrameEvent>(
            router: Router<Event>,
            host: OwnerHost,
            readBaseline: ReadBaseline,
        ) {
            assert.equal(used, false);
            used = true;
            assert.equal(Reflect.ownKeys(readBaseline).length, 3);
            assert.equal(ownValue(readBaseline, 'read'), null);
            assert.equal(ownValue(readBaseline, 'readToken'), null);
            assert.equal(ownValue(readBaseline, 'activeReads'), 0);
            const initial = readOwners(host);
            assert.equal(initial.raw, 0);
            assert.equal(initial.legacy, 0);
            assert.equal(initial.owned, 'idle');
            assert.equal(router.state(), 'idle');
            const original = router.dispatch;
            let scope = 'none';
            const bridge: Router<Event> = {
                state: () => router.state(),
                dispatch(event, request) {
                    const answer = original.call(router, event, request);
                    try {
                        if (
                            request &&
                            typeof request === 'object' &&
                            ownValue(request, 'op') === 'start'
                        ) {
                            assert.equal(scope, 'none');
                            expectFrozenSelectedSerialScope(ownValue(request, 'scope'), captureId);
                            scope = 'selected';
                        }
                    } catch {
                        scope = 'invalid';
                    }
                    return answer;
                },
            };
            const a2 = observeNativeCancel(bridge, captureId);
            const dispatch: typeof original = (event, request) => bridge.dispatch(event, request);
            router.dispatch = dispatch;
            let phase: 'new' | 'held' | 'admitted' | 'released' | 'retired' | 'closed' | 'refused' =
                'new';
            let temp: string | undefined;
            let readToken: object | undefined;
            let rawWriter: Promise<boolean> | undefined;
            let rawSettlement: 'pending' | 'fulfilled' | 'rejected' = 'pending';
            const observation = (
                row: WorkloadObservation,
                expected: 'new' | 'held' | 'admitted' | 'released',
                check: 'held' | 'cancel-admitted' | 'read-released' | 'retired',
                next: 'held' | 'admitted' | 'released' | 'retired',
            ) => {
                const possible = phase === expected;
                phase = 'refused';
                assert.ok(possible, 'Private native observation out of order.');
                assert.equal(router.dispatch, dispatch);
                assert.equal(scope, 'selected' as typeof scope);
                assert.ok(row.catalog === catalog, 'Private catalog identity changed.');
                const now = checkPhysical(row.physical, before.parent);
                if (check === 'held') {
                    assert.ok(now.temp);
                    temp = now.temp;
                } else if (check === 'cancel-admitted' || check === 'read-released') {
                    assert.ok(now.temp === temp, 'Private staging identity changed.');
                } else {
                    assert.ok(now.temp === undefined, 'Private staging file still present.');
                }
                const hostOwners = readOwners(host);
                assert.ok(
                    hostOwners.rawSet === initial.rawSet &&
                        hostOwners.legacySet === initial.legacySet &&
                        hostOwners.registry === initial.registry,
                    'Native owner object changed.',
                );
                assert.equal(hostOwners.legacy, 0);
                assert.equal(hostOwners.raw, check === 'retired' ? 0 : 1);
                assert.equal(row.owners?.export, hostOwners.raw);
                const token = ownValue(row, 'readToken');
                assert.ok(
                    token &&
                        typeof token === 'object' &&
                        !types.isProxy(token) &&
                        Object.getPrototypeOf(token) === null &&
                        Object.isFrozen(token) &&
                        Reflect.ownKeys(token).length === 0 &&
                        token !== lifetime,
                    'Missing local opaque read token.',
                );
                if (check === 'held') {
                    assert.ok(hostOwners.only);
                    readToken = token;
                    rawWriter = hostOwners.only;
                    Promise.prototype.then.call(
                        rawWriter,
                        () => {
                            rawSettlement = 'fulfilled';
                        },
                        () => {
                            rawSettlement = 'rejected';
                        },
                    );
                } else {
                    assert.ok(token === readToken, 'Held read identity changed.');
                    assert.ok(rawWriter, 'Raw native writer was not bound.');
                }
                if (check === 'retired') {
                    assert.equal(hostOwners.only, undefined);
                    assert.equal(rawSettlement, 'rejected');
                } else {
                    assert.ok(hostOwners.only === rawWriter, 'Raw native writer Promise changed.');
                    assert.equal(rawSettlement, 'pending');
                }
                assertNativeCancelState(
                    {
                        trace: a2.status(),
                        read: row.read,
                        activeReads: row.activeReads,
                        saveInvoked: row.saveInvoked,
                        downloads: row.downloads,
                        route: router.state(),
                        exportOwner: hostOwners.owned,
                        owners: row.owners,
                    },
                    check,
                );
                if (check === 'retired') {
                    a2.finish();
                    router.dispatch = original;
                }
                phase = next;
            };
            return {
                observeHeld: (row: WorkloadObservation) => observation(row, 'new', 'held', 'held'),
                observeCancelAdmitted: (row: WorkloadObservation) =>
                    observation(row, 'held', 'cancel-admitted', 'admitted'),
                // Future producer snapshots synchronously after releasing the same
                // hold and before the real iterator's first resumption microtask.
                observeReadRelease: (row: WorkloadObservation) =>
                    observation(row, 'admitted', 'read-released', 'released'),
                observeRetired: (row: WorkloadObservation) =>
                    observation(row, 'released', 'retired', 'retired'),
                observeNormalClose(close: {
                    lifetime: object;
                    actualProductQuitRequested: true;
                    quitBarrierReady: true;
                    ordinaryRelease: true;
                    fallbackUsed: false;
                    code: 0;
                    signal: null;
                }): void {
                    const possible = phase === 'retired';
                    phase = 'refused';
                    assert.ok(possible, 'Ordinary close must follow verified retirement.');
                    const expected = {
                        lifetime,
                        actualProductQuitRequested: true,
                        quitBarrierReady: true,
                        ordinaryRelease: true,
                        fallbackUsed: false,
                        code: 0,
                        signal: null,
                    };
                    assert.equal(Reflect.ownKeys(close).length, Object.keys(expected).length);
                    for (const [key, value] of Object.entries(expected))
                        assert.ok(
                            ownValue(close, key) === value,
                            'Ordinary close observation differs.',
                        );
                    phase = 'closed';
                },
            };
        },
    };
}
