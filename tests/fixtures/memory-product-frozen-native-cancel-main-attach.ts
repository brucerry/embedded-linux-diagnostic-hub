import assert from 'node:assert/strict';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { types } from 'node:util';
import { physicalFS } from '../../electron/physical-fs';
import { NativeCaptureHost } from '../../electron/capture-host';
import { NativeCaptureStore } from '../../electron/capture-store';
import { CaptureRpcServer } from '../../shared/capture-rpc';
import type { BrowserWindow } from 'electron';
import { prepareFrozenNativeCancelAdapter } from './memory-product-frozen-native-cancel-adapter';
import { NativeCaptureCatalog } from '../../electron/capture-catalog';
import type { createNativeExportRouter } from '../../electron/native-export-router';
import { frozenCancelProducer } from './memory-product-frozen-native-cancel-producer';
import { workerReadFault } from './memory-product-worker-faults';
import { bindFrozenOriginalMainReadyPublisher } from './memory-product-frozen-native-cancel-main-ready-channel';
import {
    checkFrozenNativeCancelSource,
    expectFrozenSelectedSerialScope,
} from './memory-product-frozen-native-cancel-source';

// All returned observer handles remain reachable until their own close acknowledges.
const localObservationHandles = new Set<number | { closeSync(): void }>();
const retainFd = (fd: number) => {
    assert.ok(!localObservationHandles.has(fd));
    localObservationHandles.add(fd);
    return fd;
};
const closeFd = (fd: number) => {
    physicalFS.closeSync(fd);
    localObservationHandles.delete(fd);
};
type Router = ReturnType<typeof createNativeExportRouter>;
type Anchor = {
    router: Router;
    pending: Promise<NativeCaptureHost>;
    host: NativeCaptureHost;
    profile: string;
    ownsProfile: boolean;
    idle: boolean;
};
const apply = Reflect.apply;
const own = (obj: object, key: string): unknown => {
    assert.ok(!types.isProxy(obj));
    const field = Object.getOwnPropertyDescriptor(obj, key);
    assert.ok(field && Object.hasOwn(field, 'value'));
    return field.value;
};
const setPrototype = Set.prototype;
const setSize = Object.getOwnPropertyDescriptor(setPrototype, 'size')!.get!;
const setValues = setPrototype.values;
const setNext = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(apply(setValues, new Set(), [])), 'next',
)!.value as () => IteratorResult<unknown>;
const mapPrototype = Map.prototype;
const mapSize = Object.getOwnPropertyDescriptor(mapPrototype, 'size')!.get!;
const mapGet = mapPrototype.get;
const count = (value: unknown) => {
    assert.ok(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
    return value;
};
const setCount = (value: unknown): number => {
    assert.ok(types.isSet(value) && Object.getPrototypeOf(value) === setPrototype);
    return count(apply(setSize, value, []));
};
const mapCount = (value: unknown): number => {
    assert.ok(types.isMap(value) && Object.getPrototypeOf(value) === mapPrototype);
    return count(apply(mapSize, value, []));
};
const sum = (...values: number[]) => count(values.reduce((n, value) => n + count(value), 0));
const flag = (value: unknown) => {
    assert.equal(typeof value, 'boolean');
    return Number(value);
};
const optionalStringOwner = (value: unknown) => {
    assert.ok(value === undefined || typeof value === 'string');
    return Number(value !== undefined);
};
const optionalPromiseOwner = (value: unknown) => {
    assert.ok(value === undefined || types.isPromise(value));
    return Number(value !== undefined);
};
function fullOwners(host: NativeCaptureHost, store: NativeCaptureStore, localReaders: number) {
    assert.equal(own(host, 'store'), store);
    const server = own(host, 'server');
    assert.ok(server && typeof server === 'object' && !types.isProxy(server) &&
        Object.getPrototypeOf(server) === CaptureRpcServer.prototype);
    assert.equal(flag(own(host, 'closing')), 0);
    assert.equal(flag(own(server, 'disposed')), 0);
    assert.equal(flag(own(store, 'closed')), 0);
    assert.equal(mapCount(own(store, 'readers')), localReaders);
    return {
        writer: sum(optionalStringOwner(own(server, 'writer')),
            optionalPromiseOwner(own(server, 'beginning')), optionalStringOwner(own(store, 'active')),
            flag(own(store, 'modifying'))),
        reader: sum(mapCount(own(server, 'readers')), localReaders),
        pin: sum(mapCount(own(server, 'pins')), count(own(server, 'pinReservations')), count(own(store, 'pins'))),
        export: setCount(own(host, 'exports')),
        rpc: count(own(server, 'calls')),
        cleanup: sum(setCount(own(server, 'mutations')), setCount(own(store, 'deleting')),
            setCount(own(store, 'resultWriting')), optionalPromiseOwner(own(store, 'operation')),
            count(own(store, 'listing')), mapCount(own(store, 'metadataQueues')),
            mapCount(own(store, 'metadataUncertain')), mapCount(own(store, 'jsonOperations')),
            flag(own(store, 'closing'))),
    };
}
function rawSingleton(value: unknown) {
    assert.equal(setCount(value), 1);
    const iterator = apply(setValues, value, []);
    const first = apply(setNext, iterator, []);
    assert.ok(first.done === false && types.isPromise(first.value));
    assert.equal(apply(setNext, iterator, []).done, true);
    return first.value;
}
const absent = (filename: string) => {
    try {
        physicalFS.lstatSync(filename);
    } catch (error) {
        assert.equal((error as NodeJS.ErrnoException).code, 'ENOENT');
        return;
    }
    assert.fail('Private export target is not absent.');
};
const ownership = (stat: { uid: bigint; mode: bigint; dev: bigint; ino: bigint }) => {
    assert.ok(process.getuid && process.geteuid && process.getuid() > 0 &&
        process.getuid() === process.geteuid() && stat.uid === BigInt(process.getuid()) &&
        stat.ino > 0n);
    return { dev: stat.dev.toString(), ino: stat.ino.toString() };
};
const privateDir = (folder: string) => {
    const stat = physicalFS.lstatSync(folder, { bigint: true });
    assert.ok(path.isAbsolute(folder) && path.normalize(folder) === folder &&
        physicalFS.realpathSync.native(folder) === folder &&
        stat.isDirectory() && !stat.isSymbolicLink() && (stat.mode & 0o7777n) === 0o700n);
    return ownership(stat);
};
const tmpName =
    /^\.diagnostic-hub-export-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.tmp$/u;
function openPhysical(profile: string, root: string) {
    // Linux-only fixture proof: no name-only or platform fallback.
    assert.equal(process.platform, 'linux');
    assert.ok(physicalFS.constants.O_NOFOLLOW > 0 && physicalFS.constants.O_DIRECTORY > 0);
    assert.equal(path.basename(profile), 'profile');
    assert.equal(path.basename(root), 'exports');
    assert.equal(path.dirname(profile), path.dirname(root));
    const common = path.dirname(root);
    const commonId = privateDir(common);
    const profileId = privateDir(profile);
    const initial = privateDir(root);
    assert.notDeepEqual(profileId, initial);
    assert.notDeepEqual(commonId, profileId);
    assert.notDeepEqual(commonId, initial);
    const fd = retainFd(physicalFS.openSync(root,
        physicalFS.constants.O_RDONLY | physicalFS.constants.O_NOFOLLOW |
        physicalFS.constants.O_DIRECTORY | physicalFS.constants.O_NONBLOCK));
    const descriptor = '/proc/self/fd/' + fd;
    let closed = false;
    const check = () => {
        assert.ok(!closed && fd > 2);
        assert.deepEqual(privateDir(common), commonId);
        assert.deepEqual(privateDir(profile), profileId);
        assert.deepEqual(privateDir(root), initial);
        const actual = physicalFS.fstatSync(fd, { bigint: true });
        assert.ok(actual.isDirectory() && (actual.mode & 0o7777n) === 0o700n);
        assert.deepEqual(ownership(actual), initial);
        assert.equal(physicalFS.realpathSync.native(descriptor), root);
        assert.deepEqual(ownership(physicalFS.statSync(descriptor, { bigint: true })), initial);
    };
    const inventory = () => {
        check();
        const target = 'cancel-results.json' as const;
        absent(path.join(descriptor, target));
        absent(path.join(root, target));
        const entries: Array<{ dev: string; ino: string; name: string; kind: 'file';
            physical: true; links: 1 }> = [];
        const cursor = physicalFS.opendirSync(descriptor);
        localObservationHandles.add(cursor);
        try {
            const entry = cursor.readSync();
            if (entry) {
                assert.ok(tmpName.test(entry.name) && entry.isFile() && !entry.isSymbolicLink());
                assert.equal(cursor.readSync(), null);
                const named = path.join(descriptor, entry.name);
                const realNamed = path.join(root, entry.name);
                const first = physicalFS.lstatSync(named, { bigint: true });
                assert.ok(first.isFile() && !first.isSymbolicLink() && first.nlink === 1n);
                const id = ownership(first);
                assert.equal(id.dev, initial.dev);
                const leaf = retainFd(physicalFS.openSync(named,
                    physicalFS.constants.O_RDONLY | physicalFS.constants.O_NOFOLLOW |
                    physicalFS.constants.O_NONBLOCK));
                const same = (stat: typeof first) => {
                    assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1n &&
                        stat.uid === first.uid && stat.mode === first.mode &&
                        stat.dev === first.dev && stat.ino === first.ino);
                };
                try {
                    same(physicalFS.fstatSync(leaf, { bigint: true }));
                    same(physicalFS.lstatSync(named, { bigint: true }));
                    same(physicalFS.lstatSync(realNamed, { bigint: true }));
                    assert.equal(physicalFS.realpathSync.native('/proc/self/fd/' + leaf), realNamed);
                    same(physicalFS.fstatSync(leaf, { bigint: true }));
                } finally {
                    closeFd(leaf);
                }
                same(physicalFS.lstatSync(named, { bigint: true }));
                entries.push({ ...id, name: entry.name, kind: 'file', physical: true, links: 1 });
            }
        } finally {
            cursor.closeSync();
            localObservationHandles.delete(cursor);
        }
        check();
        absent(path.join(descriptor, target));
        absent(path.join(root, target));
        return {
            parent: { ...initial, kind: 'directory' as const, physical: true as const, private: true as const },
            target, final: 'ENOENT' as const, entries,
        };
    };
    check();
    return { inventory, retireAfterProof() {
        assert.equal(inventory().entries.length, 0);
        closeFd(fd);
        closed = true;
    } };
}
type Physical = ReturnType<ReturnType<typeof openPhysical>['inventory']>;
type Fragment = {
    read: ReturnType<typeof workerReadFault.status>;
    activeReads: number;
    readToken: object;
    reader: number;
    pin: number;
    export: number;
    physical: Physical;
};
function actualFragment(
    host: NativeCaptureHost,
    store: NativeCaptureStore,
    captureId: string,
    custody: ReturnType<typeof openPhysical>,
    producer: ReturnType<typeof frozenCancelProducer.bind>,
    expect: 'held' | 'released' | 'retired',
): Fragment {
    assert.equal(own(host, 'store'), store);
    const witness = producer.readWitness();
    assert.ok(witness.state === expect && witness.token);
    const raw = own(host, 'exports'), legacy = own(host, 'legacyExports');
    assert.notEqual(raw, legacy);
    assert.equal(setCount(legacy), 0);
    const readers = own(store, 'readers');
    const retired = expect === 'retired';
    const read = workerReadFault.status();
    assert.ok(read?.action === 'hold' && read.entered === true && read.released === (expect !== 'held'));
    assert.equal(workerReadFault.activeReads(), retired ? 0 : 1);
    assert.equal(mapCount(readers), retired ? 0 : 1);
    if (!retired) {
        assert.equal(apply(mapGet, readers, [captureId]), 1);
        assert.ok(producer.writerMatches(rawSingleton(raw)));
    } else assert.equal(setCount(raw), 0);
    const pin = count(own(store, 'pins'));
    assert.ok(retired ? pin === 0 : pin > 0);
    const physical = custody.inventory();
    assert.equal(physical.entries.length, retired ? 0 : 1);
    return { read, activeReads: workerReadFault.activeReads(), readToken: witness.token,
        reader: mapCount(readers), pin, export: setCount(raw), physical };
}

/** Dormant same-main-realm test fixture. The normal product has no import/registration. */
export function createFrozenNativeMainAttachment() {
    let publisher: ReturnType<typeof bindFrozenOriginalMainReadyPublisher> | undefined;
    try { publisher = bindFrozenOriginalMainReadyPublisher(); } catch {}
    let anchor: Anchor | undefined;
    let resolved = false;
    let refused = false;
    let selected = false;
    let releaseFragment: Fragment | undefined;
    let retainedCustody: ReturnType<typeof openPhysical> | undefined;
    let observedWindow: BrowserWindow | undefined;
    let observedContents: BrowserWindow['webContents'] | undefined;
    let observedSession: BrowserWindow['webContents']['session'] | undefined;
    let observedProfile: string | undefined;
    let downloadSeen = false;
    let saveSeen = false;
    let casePrepared = false;
    let saveDialogPromise: Promise<{ canceled: boolean; filePath?: string }> | undefined;
    let expectedSave: string | undefined;
    let retiredLocally = false;
    let naturalWindowsClosed = false;
    let naturalQuitReady = false;
    return {
        phasedReadChannelActive: () => publisher?.phaseChallengeActive() === true,
        // Passive observer on actual private window session before original loadURL.
        observeTrustedWindow(window: BrowserWindow, profile: string, ownsProfile: boolean, idle: boolean): void {
            if (refused) return;
            try {
                assert.ok(!observedWindow && !selected && ownsProfile && idle && !window.isDestroyed());
                observedWindow = window;
                observedProfile = profile;
                observedContents = window.webContents;
                observedSession = observedContents.session;
                observedSession.on('will-download', () => { downloadSeen = true; });
            } catch { refused = true; }
        },
        // Observes the genuine stock dialog Promise after the original call, without chaining it.
        observeSavePending(pending: Promise<NativeCaptureHost> | undefined, format: unknown,
            dialog: Promise<{ canceled: boolean; filePath?: string }>): void {
            if (refused) return;
            try {
                assert.ok(casePrepared && selected && !saveSeen && !saveDialogPromise && expectedSave && anchor &&
                    pending === anchor.pending && format === 'json' && types.isPromise(dialog) &&
                    observedWindow && !observedWindow.isDestroyed() && observedWindow.webContents === observedContents &&
                    observedContents?.session === observedSession && !downloadSeen);
                saveDialogPromise = dialog;
                publisher?.phase('save-dialog-pending');
            } catch { refused = true; }
        },
        // Called after the original Promise settles, before returning the unchanged result.
        observeActualSave(pending: Promise<NativeCaptureHost> | undefined, format: unknown,
            dialog: Promise<{ canceled: boolean; filePath?: string }>,
            result: { canceled: boolean; filePath?: string }): void {
            if (refused) return;
            try {
                assert.ok(selected && casePrepared && !saveSeen && expectedSave && anchor &&
                    saveDialogPromise === dialog &&
                    pending === anchor.pending && format === 'json' &&
                    result.canceled === false && result.filePath === expectedSave);
                saveSeen = true;
            } catch { refused = true; }
        },
        observeWindowAllClosed(window: BrowserWindow): void {
            if (refused) return;
            try {
                assert.ok(!naturalWindowsClosed && retiredLocally &&
                    window === observedWindow && window.isDestroyed() && !downloadSeen);
                naturalWindowsClosed = true;
            } catch { refused = true; }
        },
        observeOriginalQuitReady(): void {
            if (refused) return;
            try {
                assert.ok(naturalWindowsClosed && retiredLocally && !naturalQuitReady && !downloadSeen);
                naturalQuitReady = true;
                publisher?.ready();
            } catch { refused = true; }
        },
        localBeforeExitState(): 'unbound' | 'local-retired' | 'local-quit-ready' {
            if (refused || downloadSeen) return 'unbound';
            if (naturalQuitReady) return 'local-quit-ready';
            return retiredLocally ? 'local-retired' : 'unbound';
        },
        // Called solely from exact authorized hub:capture callback; never opens a host.
        observeTrustedHost(input: Anchor): void {
            if (refused) return;
            try {
                assert.ok(input.ownsProfile && input.idle && types.isPromise(input.pending));
                assert.ok(input.host && !types.isProxy(input.host) && Object.getPrototypeOf(input.host) === NativeCaptureHost.prototype &&
                    input.router && !types.isProxy(input.router) && typeof input.router.dispatch === 'function');
                if (anchor) {
                    assert.ok(anchor.host === input.host && anchor.router === input.router &&
                        anchor.pending === input.pending && anchor.profile === input.profile);
                    return;
                }
                const observed = Object.freeze({ ...input });
                anchor = observed;
                void Promise.prototype.then.call(observed.pending, (host) => {
                    if (host === observed.host && anchor === observed) resolved = true;
                    else refused = true;
                }, () => { refused = true; });
            } catch { refused = true; }
        },
        select(
            profile: 'frozen-v060-25940ec-results-cancel',
            source: Parameters<typeof checkFrozenNativeCancelSource>[0],
            input: { captureId: string; exactProfile: string; exportRoot: string },
            afterHeld?: () => void,
        ) {
            assert.equal(profile, 'frozen-v060-25940ec-results-cancel');
            checkFrozenNativeCancelSource(source);
            assert.ok(anchor && resolved && !refused && !selected && observedWindow &&
                !observedWindow.isDestroyed() && observedWindow.webContents === observedContents &&
                observedContents?.session === observedSession && observedProfile === anchor.profile && !downloadSeen && !saveSeen);
            selected = true;
            const { host, router } = anchor;
            const captureId = input.captureId, exactProfile = input.exactProfile, exportRoot = input.exportRoot;
            assert.equal(anchor.profile, exactProfile);
            assert.equal(router.state(), 'idle');
            expectFrozenSelectedSerialScope(
                { ids: [captureId], title: 'Selected Serial captures' }, captureId);
            const store = own(host, 'store') as NativeCaptureStore;
            assert.ok(store && typeof store === 'object' && !types.isProxy(store) &&
                Object.getPrototypeOf(store) === NativeCaptureStore.prototype);
            assert.equal(setCount(own(host, 'exports')), 0);
            assert.equal(setCount(own(host, 'legacyExports')), 0);
            const selectedReaders = own(store, 'readers'), selectedServer = own(host, 'server');
            assert.equal(mapCount(selectedReaders), 0);
            assert.equal(count(own(store, 'pins')), 0);
            assert.equal(workerReadFault.status(), null);
            assert.equal(workerReadFault.activeReads(), 0);
            assert.ok(Object.values(fullOwners(host, store, 0)).every((value) => value === 0));
            // Existing profile and export root are independently prepared; no mkdir/cleanup.
            const custody = openPhysical(anchor.profile, exportRoot);
            retainedCustody = custody;
            assert.equal(custody.inventory().entries.length, 0);
            const catalog = own(store, 'catalog');
            assert.ok(catalog && !types.isProxy(catalog) && Object.getPrototypeOf(catalog) === NativeCaptureCatalog.prototype);
            const page = NativeCaptureCatalog.prototype.page;
            const admission = () => {
                assert.equal(own(host, 'store'), store);
                assert.equal(own(store, 'catalog'), catalog);
                const rows = apply(page, catalog, [0, Number.MAX_SAFE_INTEGER, 1]);
                assert.equal(rows.length, 1);
                assert.equal(rows[0].id, captureId);
                assert.ok(Number.isSafeInteger(rows[0].sequence) && rows[0].sequence > 0);
                return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
            };
            const initialCatalog = admission();
            expectedSave = path.join(exportRoot, 'cancel-results.json');
            // Private main-realm lifetime label only; it is NOT an external exit witness.
            const lifetime = Object.freeze(Object.create(null) as object);
            const adapter = prepareFrozenNativeCancelAdapter(source, { captureId, catalog: initialCatalog, lifetime },
                custody.inventory());
            type Adapter = ReturnType<typeof prepareFrozenNativeCancelAdapter>;
            const witness = adapter.attach(router, host as unknown as Parameters<Adapter['attach']>[1],
                { read: null, activeReads: 0, readToken: null });
            let producer: ReturnType<typeof frozenCancelProducer.bind>;
            let phase: 'new' | 'armed' | 'held' | 'admitted' | 'released' | 'retired' = 'new';
            const sample = (expect: 'held' | 'released' | 'retired') => {
                assert.ok(!refused && retainedCustody === custody);
                assert.equal(admission(), initialCatalog);
                assert.equal(own(store, 'readers'), selectedReaders);
                assert.equal(own(host, 'server'), selectedServer);
                return actualFragment(host, store, captureId, custody, producer, expect);
            };
            const actualRow = (fragment: Fragment) => {
                assert.ok(saveSeen && !downloadSeen && observedWindow && !observedWindow.isDestroyed() &&
                    observedWindow.webContents === observedContents && observedContents?.session === observedSession);
                return { read: fragment.read, activeReads: fragment.activeReads,
                    readToken: fragment.readToken, physical: fragment.physical,
                    catalog: initialCatalog, saveInvoked: saveSeen, downloads: Number(downloadSeen),
                    owners: fullOwners(host, store, fragment.reader) };
            };
            let held: Fragment | undefined;
            let admitted: Fragment | undefined;
            const matchStage = (a: Fragment, b: Fragment) => {
                assert.equal(a.readToken, b.readToken);
                assert.deepEqual(a.physical.parent, b.physical.parent);
                assert.deepEqual(a.physical.entries, b.physical.entries);
            };
            // Fixed private release observer, never invokes an operation or exposes authority.
            producer = frozenCancelProducer.bind({ host, store, captureId: captureId, afterHeld,
                afterRelease: () => {
                    try {
                        assert.equal(phase, 'admitted');
                        assert.equal(releaseFragment, undefined);
                        const observed = sample('released');
                        assert.ok(admitted);
                        matchStage(admitted, observed);
                        witness.observeReadRelease(actualRow(observed));
                        releaseFragment = observed;
                        phase = 'released';
                    } catch {
                        refused = true;
                        throw Error('Private release observation refused.');
                    }
                },
            });
            assert.equal(workerReadFault.wrap(store), store);
            const step = (fn: () => void) => {
                assert.ok(!refused);
                try { fn(); } catch {
                    refused = true;
                    throw Error('Private observation refused.');
                }
            };
            return Object.freeze({
                // Only original one-shot private fixture control, no direct UI/export/cancel route.
                armExistingReadGate: () => step(() => {
                    assert.equal(phase, 'new');
                    assert.ok(!saveSeen && !downloadSeen && router.state() === 'idle');
                    assert.equal(workerReadFault.status(), null);
                    assert.equal(workerReadFault.activeReads(), 0);
                    assert.ok(Object.values(fullOwners(host, store, 0)).every((value) => value === 0));
                    assert.equal(admission(), initialCatalog);
                    workerReadFault.arm('hold');
                    phase = 'armed';
                    casePrepared = true;
                    publisher?.phase('prepared');
                }),
                observeHeld: () => step(() => {
                    assert.equal(phase, 'armed');
                    held = sample('held');
                    witness.observeHeld(actualRow(held));
                    phase = 'held';
                    publisher?.phase('held');
                }),
                observeCancelAdmittedAndReleaseOriginalGate: () => step(() => {
                    assert.equal(phase, 'held');
                    admitted = sample('held');
                    matchStage(held!, admitted);
                    witness.observeCancelAdmitted(actualRow(admitted));
                    phase = 'admitted';
                    // No await or external callback from A6 admission to original resolver.
                    workerReadFault.release();
                    assert.ok(!refused && (phase as string) === 'released' && releaseFragment);
                }),
                observeCapturedRelease: () => step(() => {
                    assert.equal(phase, 'released');
                    assert.ok(releaseFragment && admitted);
                    matchStage(admitted, releaseFragment);
                }),
                observeRetired: () => step(() => {
                    assert.equal(phase, 'released');
                    assert.ok(releaseFragment && admitted);
                    matchStage(admitted, releaseFragment);
                    const retired = sample('retired');
                    assert.equal(retired.readToken, releaseFragment.readToken);
                    assert.deepEqual(retired.physical.parent, releaseFragment.physical.parent);
                    witness.observeRetired(actualRow(retired));
                    // Only releases fixture's own read-only directory handle. Not product close.
                    custody.retireAfterProof();
                    retainedCustody = undefined;
                    phase = 'retired';
                    retiredLocally = true;
                    publisher?.phase('retired');
                }),
            });
        },
    };
}

export const frozenNativeMainAttachment = createFrozenNativeMainAttachment();
