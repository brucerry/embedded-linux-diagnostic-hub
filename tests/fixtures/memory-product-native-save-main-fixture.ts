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
import { createNativeExportHold } from './native-aggregate-export-hold';
import { witnessNativeCatalog } from './native-aggregate-catalog-witness';
import { bindNativeExportOutput } from './native-export-output-witness.mjs';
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
    const output = path.join(root, 'output'), target = path.join(output, 'report.json');
    let witness: Awaited<ReturnType<typeof createNativeAggregateExportWitness>> | undefined;
    let destinationWitness: Awaited<ReturnType<typeof bindNativeExportOutput>> | undefined;
    let host: NativeCaptureHost | undefined;
    let store: CaptureRepository | undefined;
    let held: ReturnType<ReturnType<typeof createNativeExportHold>['arm']> | undefined;
    let controller: ReturnType<typeof createNativeExportHold> | undefined;
    let mode: 'cancelled' | 'read-failure' | undefined;
    let initialCancels = 0;
    let fixtureCapture: string | undefined;
    let selectionCalls = 0;
    let selectionBaseline = 0;
    let calibrated = false;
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
            const original = Buffer.from('original fixture report');
            await fs.writeFile(target, original, { flag: 'wx', mode: 0o600 });
            destinationWitness = await bindNativeExportOutput(output, original);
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
            controller = createNativeExportHold(store, fixtureCapture);
            const inventory = await witnessNativeCatalog(store);
            assert.deepEqual([inventory.rows, inventory.pages], [25, 3]);
            witness = await createNativeAggregateExportWitness({
                host: native, output, countDestinationSelections: () => selectionCalls,
                countBrowserDownloads: sources.downloadEvents, frame: sources.frame,
                routerPhase: sources.router,
            });
        },
        async calibrateDestinationChecks() {
            assert.ok(!calibrated && !held && !mode && destinationWitness);
            calibrated = true;
            const witness = destinationWitness;
            const baseline = selectionCalls;
            const original = Buffer.from('original fixture report');
            const control = async () => assert.deepEqual(await fs.readFile(target), original);
            async function sample(check: () => Promise<unknown>) {
                assertIdle();
                const start = process.hrtime.bigint();
                await check();
                await check();
                const elapsed = Number(process.hrtime.bigint() - start) / 1e6;
                assert.ok(Number.isFinite(elapsed) && elapsed >= 0);
                assertIdle();
                assert.equal(selectionCalls, baseline);
                return elapsed;
            }
            const rows = [];
            for (let i = 0; i < 80; i++) {
                let plain: number, watched: number;
                if (i % 2 === 0) {
                    plain = await sample(control);
                    watched = await sample(witness.unchanged);
                } else {
                    watched = await sample(witness.unchanged);
                    plain = await sample(control);
                }
                if (i >= 16) rows.push({ plain, watched, extra: watched - plain });
            }
            assert.equal(rows.length, 64);
            await witness.unchanged();
            assertIdle();
            function quantile(values: number[], q: number) {
                return values.sort((a, b) => a - b)[Math.ceil(values.length * q) - 1];
            }
            const summaries = (values: number[]) => ({
                p50: quantile(values, 0.5), p95: quantile(values, 0.95),
            });
            return { pairs: rows.length, bytes: original.length, node: process.version,
                electron: process.versions.electron, arch: process.arch,
                controlMs: summaries(rows.map(row => row.plain)),
                witnessMs: summaries(rows.map(row => row.watched)),
                extraMs: summaries(rows.map(row => row.extra)), qualified: false as const };
        },
        async destination(format: string) {
            assert.equal(format, 'json');
            assert.ok(held && mode && destinationWitness);
            await destinationWitness.unchanged();
            assert.ok(held && mode);
            assert.equal(selectionCalls, selectionBaseline);
            selectionCalls++;
            return target;
        },
        snapshot,
        async arm(wanted: 'cancelled' | 'read-failure') {
            assert.ok(controller && !held);
            assert.ok(wanted === 'cancelled' || wanted === 'read-failure');
            const initial = await snapshot();
            selectionBaseline = initial.destinationSelections;
            initialCancels = initial.cancelDeliveries;
            held = controller.arm(wanted, assertIdle);
            mode = wanted;
        },
        readReached() { return held?.held() ?? false; },
        async cancelReached() {
            return (await snapshot()).cancelDeliveries === initialCancels + 1;
        },
        async release() {
            assert.ok(held && mode);
            const seen = await snapshot();
            assert.equal(seen.cancelDeliveries, initialCancels + Number(mode === 'cancelled'));
            if (mode === 'cancelled') assert.equal(seen.cancelRequest, seen.activeRequest);
            held.release();
        },
        async finish() {
            if (!held) return;
            // Incomplete and unjoined runs are terminal for this diagnostic child.
            if (held.held()) held.release();
            held.finish();
            held = undefined;
            mode = undefined;
            assertIdle();
            assert.ok(destinationWitness);
            await destinationWitness.unchanged();
            assertIdle();
        },
    };
}
