/** Diagnostic-only bridge; never compiled into a release bundle. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import type { NativeCaptureHost } from '../../electron/capture-host';
import type { CaptureRepository } from '../../shared/capture-store';
import { CaptureWriter } from '../../shared/capture-writer';
import { observeNativeCapture } from './memory-product-native-main-state';
import type { CancelSaveSnapshot } from './native-save-cancel-contract';

function sha(value: Buffer | string) {
    return createHash('sha256').update(value).digest('hex');
}
type State = 'idle' | 'active' | 'unresolved';
export function createPrivateNativeSaveFixture(
    profile: string,
    sources: {
        frame(): { url: string; mainFrame: boolean };
        router(): State;
        downloadEvents(): number;
    },
) {
    assert.equal(process.platform, 'darwin');
    assert.equal(process.arch, 'arm64');
    assert.equal(process.versions.electron, '44.5.1');
    const runner = realpathSync(process.env.RUNNER_TEMP ?? '');
    const named = process.env.HUB_PRIVATE_RESULTS_SAVE_SMOKE ?? '';
    assert.ok(path.isAbsolute(named));
    const root = realpathSync(named);
    assert.equal(root, named);
    assert.equal(path.dirname(root), runner);
    assert.match(path.basename(root), /^\.hub-results-save-[a-zA-Z0-9]+$/);
    for (const entry of [root, profile]) {
        const meta = lstatSync(entry);
        assert.ok(meta.isDirectory() && !meta.isSymbolicLink());
        assert.equal(meta.mode & 0o777, 0o700);
        assert.equal(meta.uid, process.getuid?.());
        assert.equal(realpathSync(entry), entry);
    }
    assert.equal(profile, path.join(root, 'profile'));
    const output = path.join(root, 'output'), target = path.join(output, 'original.json');
    let host: NativeCaptureHost | undefined;
    let store: CaptureRepository | undefined;
    let original: CaptureRepository['read'] | undefined;
    let fixtureCapture: string | undefined;
    let selectionCalls = 0, cancelRequests = 0;
    let stage: 'unarmed' | 'armed' | 'holding' | 'released' | 'expired' = 'unarmed';
    let releaseHeld: (() => void) | undefined;
    function hostState(): State {
        const h = host as unknown as { ownedResultsExport?: { status(): unknown } } | undefined;
        const state = h?.ownedResultsExport?.status();
        assert.ok(state === 'idle' || state === 'active' || state === 'unresolved');
        return state;
    }
    function assertIdle() {
        const capture = observeNativeCapture(host);
        assert.ok(capture?.services.storeOpen);
        assert.equal(capture.owners.export, 0);
        assert.equal(capture.owners.pin, 0);
        assert.equal(capture.owners.reader, 0);
        assert.equal(sources.router(), 'idle');
        assert.equal(hostState(), 'idle');
    }
    async function snapshot(): Promise<CancelSaveSnapshot> {
        assert.ok(store && fixtureCapture);
        const frame = sources.frame();
        const rows = (await fs.readdir(output)).sort();
        assert.ok(rows.includes('original.json') && rows.length <= 2);
        const partial = rows.filter(name => name !== 'original.json');
        let stagedBytes = 0;
        for (const entry of partial) {
            assert.match(entry, /^\.diagnostic-hub-export-[a-f0-9-]{36}\.tmp$/);
            const meta = await fs.lstat(path.join(output, entry));
            assert.ok(meta.isFile() && !meta.isSymbolicLink() && meta.nlink === 1);
            stagedBytes += meta.size;
        }
        const existing = await fs.lstat(target);
        assert.ok(existing.isFile() && !existing.isSymbolicLink() && existing.nlink === 1);
        assert.ok(existing.size <= 4096);
        const owners = observeNativeCapture(host)?.owners;
        assert.ok(owners);
        // A held report owns the catalog pin. Do not open a second catalog reader there.
        const catalogSHA256 = stage === 'holding'
            ? null
            : sha(JSON.stringify(await store.page(0, 10)));
        const result = {
            rendererURL: frame.url, mainFrame: frame.mainFrame, selectionCalls, cancelRequests,
            nativeReaderEntered: stage === 'holding' || stage === 'released',
            writerOwners: owners.export, pinOwners: owners.pin, readerOwners: owners.reader,
            router: sources.router(), host: hostState(), actualDownloadEvents: sources.downloadEvents(),
            destinationSHA256: sha(await fs.readFile(target)), catalogSHA256,
            stagedFiles: partial.length, stagedBytes,
        };
        return result;
    }
    return {
        async seed(native: NativeCaptureHost) {
            assert.ok(!host);
            host = native;
            const cancel = native.cancelOwnedExport;
            native.cancelOwnedExport = (owner, id) => {
                const joined = cancel.call(native, owner, id);
                cancelRequests++;
                return joined;
            };
            store = (native as unknown as { store: CaptureRepository }).store;
            await fs.mkdir(output, { mode: 0o700 });
            await fs.writeFile(target, 'original fixture report', { flag: 'wx', mode: 0o600 });
            const stamp = '2026-12-22T00:00:00.000Z';
            const writer = await CaptureWriter.begin(store, {
                transport: 'serial', receiveTimeSource: 'local-client', runId: 'fixture',
                stepId: 'one', name: 'Private Results Save fixture', command: 'private-fixture',
                startedAt: stamp,
            });
            await writer.append(Buffer.from('synthetic fixture byte stream'), stamp, 'serial');
            fixtureCapture = (await writer.finish('prompt-observed')).id;
        },
        async destination(format: string) {
            assert.equal(format, 'json');
            assert.equal(stage, 'armed');
            assert.equal(selectionCalls++, 0);
            return target;
        },
        snapshot,
        async prepareHeldReadCancellation() {
            assertIdle();
            assert.ok(store && fixtureCapture && stage === 'unarmed' && !original);
            original = store.read;
            const repo = store, read = original, selected = fixtureCapture;
            const fixtureRead: CaptureRepository['read'] = async function* (id) {
                if (id !== selected || stage !== 'armed') {
                    yield* read.call(repo, id);
                    return;
                }
                let first = true;
                try {
                    for await (const item of read.call(repo, id)) {
                        if (first) {
                            first = false;
                            stage = 'holding';
                            let timeout: NodeJS.Timeout | undefined;
                            try {
                                await new Promise<void>((resolve, reject) => {
                                    releaseHeld = resolve;
                                    timeout = setTimeout(() => {
                                        stage = 'expired';
                                        reject(Error('Private native fixture wait expired.'));
                                    }, 15000);
                                });
                            } finally {
                                if (timeout) clearTimeout(timeout);
                                releaseHeld = undefined;
                            }
                            assert.equal(stage, 'released');
                        }
                        yield item;
                    }
                    assert.equal(first, false, 'Fixture reached no real capture reader item.');
                } finally {
                    assert.equal(repo.read, fixtureRead, 'Read fixture ownership changed.');
                    repo.read = read;
                }
            };
            store.read = fixtureRead;
            stage = 'armed';
        },
        async readReached() { return stage === 'holding'; },
        async cancelReached() { return cancelRequests === 1; },
        async releaseAndResumeSyntheticRead() {
            assert.equal(cancelRequests, 1, 'Real native Cancel did not reach the held writer.');
            assert.equal(stage, 'holding');
            assert.ok(releaseHeld);
            stage = 'released';
            releaseHeld();
        },
        async releaseIfStillHeld() {
            if (stage === 'holding') {
                assert.ok(releaseHeld);
                stage = 'released';
                releaseHeld();
            } else if (stage === 'armed') {
                assertIdle();
                assert.ok(store && original);
                store.read = original;
                stage = 'expired';
            }
        },
    };
}
