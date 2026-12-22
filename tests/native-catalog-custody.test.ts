import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { NativeCaptureStore } from '../electron/capture-store';
import { NativeCaptureCatalog } from '../electron/capture-catalog';
import { physicalFS } from '../electron/physical-fs';
import { CaptureWriter } from '../shared/capture-writer';

async function seed(store: NativeCaptureStore) {
    const ts = '2026-12-22T00:00:00.000Z';
    const writer = await CaptureWriter.begin(store, {
        transport: 'serial',
        receiveTimeSource: 'local-client',
        runId: 'fixture',
        stepId: 'one',
        name: 'Native handoff fixture',
        command: 'fixture',
        startedAt: ts,
    });
    await writer.append(Buffer.from('authoritative fixture bytes'), ts, 'serial');
    return (await writer.finish('prompt-observed')).id;
}

test('native store refuses another owner until a real reader is retired', async () => {
    const dir = await fs.mkdtemp(path.join(process.cwd(), '.native-capture-handoff-'));
    const first = await NativeCaptureStore.open(dir, { profileOwned: true });
    let next: NativeCaptureStore | undefined;
    let reader: ReturnType<NativeCaptureStore['read']> | undefined;
    try {
        const id = await seed(first);
        const catalog = await first.page(0, 10);
        reader = first.read(id);
        assert.equal((await reader.next()).done, false);
        await assert.rejects(first.close(), /Finish pending capture commits and exports/);
        await assert.rejects(NativeCaptureStore.open(dir, { profileOwned: true }), /already open/);
        for await (const item of reader) assert.ok(item.type);
        await first.close();
        next = await NativeCaptureStore.open(dir, { profileOwned: true });
        assert.deepEqual(await next.page(0, 10), catalog);
        await assert.rejects(first.page(0, 10), /closed/i);
        const contents = [];
        for await (const item of next.read(id)) contents.push(item);
        assert.ok(contents.length > 1);
    } finally {
        await reader?.return(undefined);
        await first.close();
        await next?.close();
        await fs.rm(dir, { recursive: true });
    }
});

for (const stage of ['close', 'fallback', 'open-cleanup'] as const) {
    test('catalog close refusal retains exact profile owner: ' + stage, async (t) => {
        const dir = await fs.mkdtemp(path.join(process.cwd(), '.native-catalog-custody-'));
        let owned: NativeCaptureStore | undefined;
        let catalog: NativeCaptureCatalog | undefined;
        let closeActual: (() => void) | undefined;
        let closeCalls = 0;
        const closeFault = Error('Private synthetic SQLite close refusal.');
        const original = Error('Private fixture index operation failed.');
        const failure = /Capture catalog closure was not confirmed/;
        function arm(store: NativeCaptureStore) {
            owned = store;
            catalog = (store as unknown as { catalog?: NativeCaptureCatalog }).catalog;
            assert.ok(catalog, 'Real native catalog must be present.');
            closeActual = catalog.close.bind(catalog);
            t.mock.method(catalog, 'close', () => {
                closeCalls++;
                throw closeFault;
            });
        }
        try {
            if (stage === 'open-cleanup') {
                const proto = NativeCaptureStore.prototype as unknown as {
                    recover(): Promise<void>;
                };
                const recover = proto.recover;
                const restore = t.mock.method(
                    proto,
                    'recover',
                    async function (this: NativeCaptureStore) {
                        await recover.call(this);
                        arm(this);
                        throw original;
                    },
                );
                try {
                    await assert.rejects(
                        NativeCaptureStore.open(dir, { profileOwned: true }),
                        failure,
                    );
                } finally {
                    restore.mock.restore();
                }
            } else {
                const store = await NativeCaptureStore.open(dir, { profileOwned: true });
                await seed(store);
                arm(store);
                if (stage === 'close') await assert.rejects(store.close(), failure);
                else {
                    t.mock.method(catalog!, 'page', () => {
                        throw original;
                    });
                    await assert.rejects(store.page(), failure);
                }
            }
            assert.ok(owned);
            assert.equal(closeCalls, 1);
            await assert.rejects(owned.page(), failure);
            await assert.rejects(owned.close(), failure);
            await assert.rejects(
                NativeCaptureStore.open(dir, { profileOwned: true }),
                /already open/,
            );
            assert.equal(closeCalls, 1);
            assert.equal((owned as unknown as { catalog: NativeCaptureCatalog }).catalog, catalog);
        } finally {
            closeActual?.(); // Certified synthetic teardown only; never a production retry.
            await fs.rm(dir, { recursive: true });
        }
    });
}

test('index initialization failure retains SQLite owner if close was refused', async (t) => {
    const dir = await fs.mkdtemp(path.join(process.cwd(), '.native-catalog-init-custody-'));
    const init = NativeCaptureCatalog.prototype.initialize;
    const close = NativeCaptureCatalog.prototype.close;
    let catalog: NativeCaptureCatalog | undefined;
    let calls = 0;
    try {
        t.mock.method(
            NativeCaptureCatalog.prototype,
            'initialize',
            function (this: NativeCaptureCatalog) {
                catalog = this;
                init.call(this);
                throw Error('Synthetic index initialization failure.');
            },
        );
        t.mock.method(
            NativeCaptureCatalog.prototype,
            'close',
            function (this: NativeCaptureCatalog) {
                if (this !== catalog) return close.call(this);
                calls++;
                throw Error('Synthetic SQLite close not acknowledged.');
            },
        );
        await assert.rejects(
            NativeCaptureStore.open(dir, { profileOwned: true }),
            /catalog closure was not confirmed/,
        );
        assert.ok(catalog);
        assert.equal(catalog.page(0, 1, 10).length, 0);
        await assert.rejects(NativeCaptureStore.open(dir, { profileOwned: true }), /already open/);
        assert.equal(calls, 1);
    } finally {
        if (catalog) close.call(catalog);
        await fs.rm(dir, { recursive: true });
    }
});

test('index initialization failure can fall back only after acknowledged close', async (t) => {
    const dir = await fs.mkdtemp(path.join(process.cwd(), '.native-catalog-init-fallback-'));
    const init = NativeCaptureCatalog.prototype.initialize;
    let owner: NativeCaptureStore | undefined;
    try {
        const hook = t.mock.method(
            NativeCaptureCatalog.prototype,
            'initialize',
            function (this: NativeCaptureCatalog) {
                init.call(this);
                throw Error('Synthetic recoverable catalog problem.');
            },
        );
        try {
            owner = await NativeCaptureStore.open(dir, { profileOwned: true });
        } finally {
            hook.mock.restore();
        }
        assert.match(
            owner.recoveryFailure?.message ?? '',
            /bounded directory reads remain available/,
        );
        const id = await seed(owner);
        assert.equal((await owner.page(0, 10)).records[0].id, id);
        await owner.close();
        owner = await NativeCaptureStore.open(dir, { profileOwned: true });
        assert.equal((await owner.page(0, 10)).records[0].id, id);
    } finally {
        await owner?.close();
        await fs.rm(dir, { recursive: true });
    }
});

for (const phase of ['startup', 'teardown'] as const) {
    test('unconfirmed catalog descriptor close retains owner: ' + phase, async (t) => {
        const dir = await fs.mkdtemp(path.join(process.cwd(), '.native-catalog-file-close-'));
        let owner: NativeCaptureStore | undefined;
        let noAck: import('node:fs/promises').FileHandle | undefined;
        let closeActual: (() => Promise<void>) | undefined;
        let catalog: NativeCaptureCatalog | undefined;
        let filename: string | undefined;
        let closeCalls = 0;
        let armed = phase === 'startup';
        const open = physicalFS.promises.open.bind(physicalFS.promises);
        const initialize = NativeCaptureCatalog.prototype.initialize;
        try {
            t.mock.method(
                NativeCaptureCatalog.prototype,
                'initialize',
                function (this: NativeCaptureCatalog) {
                    catalog = this;
                    return initialize.call(this);
                },
            );
            t.mock.method(physicalFS.promises, 'open', async (...args: Parameters<typeof open>) => {
                const handle = await open(...args);
                const file = String(args[0]);
                if (
                    armed &&
                    !noAck &&
                    path.dirname(file) === path.join(dir, 'captures-v1') &&
                    /^\.catalog-[a-f0-9-]+\.sqlite$/.test(path.basename(file))
                ) {
                    noAck = handle;
                    filename = file;
                    closeActual = handle.close.bind(handle);
                    t.mock.method(handle, 'close', async () => {
                        closeCalls++;
                        throw Object.assign(
                            Error('Synthetic missing file-close acknowledgement.'),
                            { code: 'ENOENT' },
                        );
                    });
                }
                return handle;
            });
            const refused = /catalog closure was not confirmed/;
            if (phase === 'startup')
                await assert.rejects(NativeCaptureStore.open(dir, { profileOwned: true }), refused);
            else {
                owner = await NativeCaptureStore.open(dir, { profileOwned: true });
                armed = true;
                await assert.rejects(owner.close(), refused);
                await assert.rejects(owner.close(), refused);
            }
            assert.ok(noAck && filename);
            if (owner)
                assert.equal(
                    (owner as unknown as { catalogUnconfirmedFile?: unknown })
                        .catalogUnconfirmedFile,
                    noAck,
                );
            assert.ok((await noAck.stat()).isFile());
            assert.ok(
                (await fs.lstat(filename)).isFile(),
                'No unlink after lost close acknowledgement.',
            );
            await assert.rejects(
                NativeCaptureStore.open(dir, { profileOwned: true }),
                /already open/,
            );
            assert.equal(closeCalls, 1);
        } finally {
            if (phase === 'startup') catalog?.close();
            await closeActual?.();
            await fs.rm(dir, { recursive: true });
        }
    });
}
