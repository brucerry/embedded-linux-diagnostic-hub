/** Diagnostic-only bridge; never compiled into a release bundle. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import type { NativeCaptureHost } from '../../electron/capture-host';
import type { CaptureRepository } from '../../shared/capture-store';
import { CaptureWriter } from '../../shared/capture-writer';
import { observeNativeCapture } from './memory-product-native-main-state';
import { createNativeAggregateExportWitness } from './native-aggregate-export-witness';
import { witnessNativeCatalog } from './native-aggregate-catalog-witness';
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
    const outcome = process.env.HUB_PRIVATE_RESULTS_OUTCOME;
    assert.ok(outcome === 'cancelled' || outcome === 'read-failure');
    const output = path.join(root, 'output'), target = path.join(output, 'report.json');
    let witness: Awaited<ReturnType<typeof createNativeAggregateExportWitness>> | undefined;
    let host: NativeCaptureHost | undefined;
    let store: CaptureRepository | undefined;
    let original: CaptureRepository['read'] | undefined;
    let fixtureCapture: string | undefined;
    let selectionCalls = 0;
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
    async function snapshot() {
        assert.ok(witness);
        return witness.snapshot();
    }
    return {
        async seed(native: NativeCaptureHost) {
            assert.ok(!host);
            host = native;
            store = (native as unknown as { store: CaptureRepository }).store;
            await fs.mkdir(output, { mode: 0o700 });
            await fs.writeFile(target, 'original fixture report', { flag: 'wx', mode: 0o600 });
            const stamp = '2026-12-22T00:00:00.000Z';
            for (let i = 0; i < 24; i++) {
                const extra = await CaptureWriter.begin(store, {
                    transport: 'serial', receiveTimeSource: 'local-client', runId: 'catalog-extra',
                    stepId: String(i), name: 'Supplemental private capture ' + i,
                    command: 'private-fixture', startedAt: stamp,
                });
                await extra.append(Buffer.from('supplemental fixture bytes ' + i), stamp, 'serial');
                await extra.finish('prompt-observed');
            }
            const writer = await CaptureWriter.begin(store, {
                transport: 'serial', receiveTimeSource: 'local-client', runId: 'fixture',
                stepId: 'one', name: 'Private Results Save fixture', command: 'private-fixture',
                startedAt: stamp,
            });
            await writer.append(Buffer.from('synthetic fixture byte stream'), stamp, 'serial');
            fixtureCapture = (await writer.finish('prompt-observed')).id;
            const inventory = await witnessNativeCatalog(store);
            assert.deepEqual([inventory.rows, inventory.pages], [25, 3]);
            witness = await createNativeAggregateExportWitness({
                host: native, output, countDestinationSelections: () => selectionCalls,
                countBrowserDownloads: sources.downloadEvents, frame: sources.frame,
                routerPhase: sources.router,
            });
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
                            if (outcome === 'read-failure') throw Error('Fixture-only native read failure.');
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
        async cancelReached() { return (await snapshot()).cancelDeliveries === 1; },
        async releaseAndResumeSyntheticRead() {
            const seen = await snapshot();
            assert.equal(seen.cancelDeliveries, outcome === 'cancelled' ? 1 : 0);
            if (outcome === 'cancelled') assert.equal(seen.cancelRequest, seen.activeRequest);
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
