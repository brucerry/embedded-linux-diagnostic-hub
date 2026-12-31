import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { expect, type Page } from '@playwright/test';
import { planShippingCycle, largeBytes } from '../../scripts/lib/shipping-workload.mjs';
import {
    serialLifecycleCoverage,
    serialExpectation,
    aggregateCaptureAccounting,
    assertDistinctAggregateScopes,
} from './memory-product-aggregate-contract';
import { exerciseProductSerial } from './memory-product-ui';
import {
    exerciseProductSerialLifecycle,
    type ProductSerialLifecycleCase,
} from './memory-product-serial-lifecycle';
import { exerciseProductSsh } from './memory-product-ssh-ui';
import {
    exerciseProductNativeSsh,
    type NativeProductSshTrust,
} from './memory-product-native-ssh-ui';
import { produceAggregateCrossPage } from './memory-product-aggregate-workloads';
import { exerciseProductResults, type ResultsCapture } from './memory-product-results-ui';
import { shippingViewer } from './shipping-viewer';
import { ProductViewerWorkers } from './memory-product-viewer-lifecycle';
import { readBrowserDownload } from './staged-workload';
import { browserExportControls } from './shipping-results';
import type { packagedWebGateway } from './packaged-web-gateway';
import type { shippingTarget } from './shipping-target';
import type { nativeControl } from './shipping-native-control.mts';

type Plan = ReturnType<typeof planShippingCycle>;
type Control = Awaited<ReturnType<typeof nativeControl>>;
export type ShippingConnections =
    | { native: Control; target: Awaited<ReturnType<typeof shippingTarget>>; gateway?: never }
    | { native?: never; target?: never; gateway: Awaited<ReturnType<typeof packagedWebGateway>> };
export const catalog = async (page: Page) => page.evaluate(() => window.memoryProduct.catalog());
type Row = Awaited<ReturnType<typeof catalog>>[number];

export async function readyStockPage(page: Page) {
    await page.getByRole('heading', { name: 'Device overview' }).waitFor({ timeout: 20000 });
    await page.getByRole('button', { name: 'Automation', exact: true }).click();
    await page.waitForFunction(
        () => {
            try {
                return Boolean((window.memoryProduct as any).bind());
            } catch {
                return false;
            }
        },
        undefined,
        { timeout: 14000 },
    );
    return page.evaluate(
        () => (window.memoryProduct as any).bind().backend as 'indexeddb' | 'native',
    );
}

export function stockWorkload(page: Page, links: ShippingConnections, directory: string) {
    const workers = new ProductViewerWorkers(page, (url) =>
        /\/assets\/export\.worker-[\w-]+\.js$/.test(new URL(url).pathname),
    );
    let downloads = 0,
        previousTrust: NativeProductSshTrust | undefined,
        anchor: Row | undefined;
    const download = () => downloads++;
    page.on('download', download);
    const assumptions = new Map<string, ResultsCapture>();
    const native = links.native;
    const bind = () => readyStockPage(page);

    async function reports(plan: Plan, selected: Row[], tail: string) {
        const extra = await produceAggregateCrossPage(page, plan.serialId, plan.crossPage ? 21 : 1);
        const expected = [...assumptions.values(), ...extra.produced];
        const actual = await catalog(page);
        const selection = [assumptions.get(selected[0].id)!];
        if (plan.crossPage) selection.push(extra.produced.at(-1)!);
        const scopes = {
            selected: selection.map((r) => r.id),
            filtered: selected.map((r) => r.id),
            all: actual.map((r) => r.id),
        };
        assertDistinctAggregateScopes(scopes);
        const sink = await mkdtemp(path.join(directory, 'reports-'));
        try {
            const value = await exerciseProductResults(page, {
                transport: 'serial',
                nativeDownload: native?.download,
                catalog: actual.map((row) => {
                    const proof = expected.find((item) => item.id === row.id);
                    assert.ok(proof);
                    return proof;
                }),
                selection,
                search: { query: tail, expectedIds: scopes.filtered },
                evidenceDirectory: sink,
                maxDownloadBytes: 16 * 1024 ** 2,
                requireCrossPage: plan.crossPage,
                clear: 'none',
                reopen: 'none',
            });
            const exports = value.exports.map(({ format, captures, bytes, sha256 }) => ({
                format,
                captures,
                bytes,
                sha256,
            }));
            const controls = native
                ? await native.resultsControls(selection[0].id)
                : await browserExportControls(page, selection[0].id);
            return { pages: value.pages, scopes, exports, covered: value.covered, controls };
        } finally {
            await rm(sink, { recursive: true, force: true });
        }
    }

    async function ssh(plan: Plan, reload = false) {
        // The target's program dictionary is a 64-entry bounded fixture. Reuse eight slots.
        // Evidence is identified by the new channel, monotonic sequence and unique capture ID.
        const ordinal = plan.serialId % 8;
        const common = {
            payloadBytes: 65536,
            ordinal,
            afterReload: async () => {
                await bind();
            },
        };
        const cases = reload
            ? ['client-reload-rearm' as const]
            : [
                  'stream' as const,
                  ...(plan.manual ? ['manual-pty' as const] : []),
                  ...(plan.navigation ? ['page-navigation' as const] : []),
                  ...(plan.loss ? ['server-loss-rearm' as const] : []),
              ];
        if (links.native) {
            const result = await exerciseProductNativeSsh(
                page,
                { descriptor: { options: links.target.options }, control: links.target.control },
                { ...common, snapshot: links.native.snapshot, scenarios: cases, previousTrust },
            );
            previousTrust = result.trust;
            return {
                receipts: result.receipts,
                ids: result.captureIds,
                capturedBytes: result.capturedBytes,
                closed: links.target.quiescent(),
            };
        }
        const gateway = links.gateway;
        const result = await exerciseProductSsh(page, gateway, {
            ...common,
            gatewayUrl: gateway.url,
            emit: async (_stage, data: any) => {
                if (data.scenario === 'connect-modal' || data.scenario.endsWith('-reconnect'))
                    assert.equal(
                        await page.evaluate(() => (window.memoryProduct as any).bindGateway()),
                        true,
                    );
            },
            scenarios: reload ? cases : ['serial-to-ssh', ...cases],
        });
        return {
            receipts: result.receipts,
            ids: result.captureIds,
            capturedBytes: result.capturedBytes,
            closed: gateway.quiescent(),
        };
    }

    async function drainWorkers() {
        const closed = await Promise.race([
            workers.settleInspectionWorkers(),
            wait(10000, null, { ref: false }),
        ]);
        assert.ok(closed, 'Dedicated worker failed to acknowledge closure.');
        assert.equal(page.workers().length, 0);
        const state = workers.snapshotObserver();
        assert.equal(state.activeBaselines, 0);
        assert.equal(state.records.length, 0);
        assert.equal(state.retiredActualClosed, state.observed);
        return {
            closed: closed.map((w) => ({ id: w.id, event: w.event })),
            observed: state.observed,
            retired: state.retiredActualClosed,
        };
    }

    async function cycle(plan: Plan, trace: (step: string) => void = () => {}) {
        const before = await catalog(page);
        const ordinal = plan.serialId;
        const tail = plan.results ? 'ship-tail-' + ordinal : '';
        await page.evaluate(
            ({ tail, lines }) =>
                window.memoryProduct.serial.configure({ tail, lines, holdPrompt: false }),
            { tail, lines: plan.payloadBytes === largeBytes },
        );
        const prior = await page.evaluate(() => window.memoryProduct.serial.snapshot());
        const start = performance.now();
        const serial = await exerciseProductSerial(page, {
            ordinal,
            payloadBytes: plan.payloadBytes,
            viewer: plan.viewer,
            resetDraft: true,
            faults: plan.faults,
            nativeDownload:
                native?.download ?? ((_format, action) => readBrowserDownload(page, action)),
        });
        const { delivered, ...first } = serial.firstRead;
        const delivery = {
            elapsedMs: performance.now() - start,
            chunks: delivered.chunks - prior.chunks,
            pulls: delivered.pulls - prior.pulls,
            delayedChunks: delivered.delayedChunks - prior.delayedChunks,
            produced: delivered.produced - prior.produced,
        };
        assert.equal(delivery.produced, plan.payloadBytes + 17);
        assert.equal(delivery.chunks, plan.payloadBytes / 16384 + 1);
        assert.equal(delivery.chunks, delivery.delayedChunks);
        assert.ok(delivery.pulls >= delivery.chunks);
        trace('serial');
        const pair = serial.catalog
            .filter((r) => r.command === 'product-qualification-' + ordinal)
            .sort((a, b) => a.sequence - b.sequence)
            .slice(0, 2);
        assert.equal(pair[0].id, first.id);
        assert.equal(pair[1].state, 'complete');
        const read = await page.evaluate((id) => window.memoryProduct.readSummary(id), pair[1].id);
        assert.equal(read.bytes, 81);
        assert.equal(read.outcome?.completion, 'prompt-observed');
        assert.ok(read.crcAndBoundariesVerified);
        anchor ??= pair[1];
        for (const row of pair) {
            if (row.committedBytes === largeBytes + 17) continue;
            const serial = serialExpectation(row === pair[0] ? plan.payloadBytes : 64, tail);
            assumptions.set(row.id, {
                ...row,
                state: 'complete',
                completion: 'prompt-observed',
                exitCode: null,
                streams: { serial },
                readableOutput: serial,
            });
        }
        const coverage = [...serial.coverage];
        let results, viewer, life, transport, collection;
        if (plan.results) {
            results = await reports(plan, pair, tail);
            coverage.push(
                'export-json',
                'export-csv',
                'export-markdown',
                'export-text',
                'export-cancel',
                'export-failure',
            );
            if (plan.crossPage) coverage.push('search-page-offscreen-selection');
            trace('results');
        }
        await page.evaluate(() =>
            window.memoryProduct.serial.configure({ lines: false, tail: '', holdPrompt: false }),
        );
        if (plan.viewer) {
            viewer = await shippingViewer(page, {
                ordinal,
                workers,
                visibility: native?.visibility,
                downloads: () => downloads,
            });
            coverage.push(...viewer.coverage);
            trace('viewer');
        }
        if (plan.lifecycle) {
            const name = plan.lifecycle as ProductSerialLifecycleCase;
            const value = await exerciseProductSerialLifecycle(page, { ordinal, cases: [name] });
            assert.ok(value.receipts.some((r) => r.scenario === name));
            life = value.receipts;
            if (name === 'unmount-remount') {
                await page.getByRole('button', { name: 'Automation', exact: true }).click();
                await expect
                    .poll(() => page.evaluate(() => (window.memoryProduct as any).verifyRemount()))
                    .toBe(true);
            }
            coverage.push(...serialLifecycleCoverage[name]);
            trace(name);
        }
        if (plan.collection) {
            assert.ok(links.gateway);
            const before = links.gateway.quiescent();
            const probes = await page.evaluate(
                (desc) => (window.memoryProduct as any).stockCollection(desc),
                links.gateway.descriptor,
            );
            assert.ok(probes.length > 20 && probes.length <= 128);
            assert.equal(new Set(probes.map((probe: any) => probe.id)).size, probes.length);
            const after = links.gateway.quiescent();
            assert.ok(after.totals.closedChannels - before.totals.closedChannels >= probes.length);
            collection = { probes, before, after };
            trace('stockCollection');
        }
        if (plan.ssh) {
            transport = await ssh(plan);
            coverage.push('stdout-stderr', 'transport-switch');
            if (plan.manual) coverage.push('manual-pty-separate');
            if (plan.loss) coverage.push('server-loss');
            if (plan.navigation) coverage.push('page-switch-active');
            trace('ssh');
        }
        const accounting = aggregateCaptureAccounting(before, await catalog(page));
        const keep = [
            anchor.id,
            ...(plan.diskRecords >= 2 ? [pair[1].id] : []),
            ...(plan.diskRecords === 3 ? [pair[0].id] : []),
        ];
        const all = await catalog(page);
        const discard = all.filter((r) => !keep.includes(r.id)).map((r) => r.id);
        await page.evaluate((ids) => window.memoryProduct.deleteCaptures(ids), discard);
        for (const id of discard) assumptions.delete(id);
        const retained = await catalog(page);
        assert.deepEqual(retained.map((row) => row.id).sort(), keep.sort());
        assert.equal(retained.length, plan.diskRecords);
        assert.equal(
            retained.reduce((n, row) => n + row.committedBytes, 0),
            plan.diskBytes,
        );
        for (const row of retained) {
            const read = await page.evaluate((id) => window.memoryProduct.readSummary(id), row.id);
            assert.ok(read.crcAndBoundariesVerified);
            assert.equal(read.bytes, row.committedBytes);
            assert.equal(read.outcome?.completion, 'prompt-observed');
        }
        coverage.push(plan.diskRecords === 1 ? 'constant-catalog' : 'bounded-growing-catalog');
        await page.getByRole('button', { name: 'Automation', exact: true }).click();
        const observedWorkers = await drainWorkers();
        return {
            plan,
            anchor: anchor.id,
            operations: serial.operations,
            viewerFiles: serial.viewerFiles,
            first,
            rearm: {
                id: pair[1].id,
                bytes: read.bytes,
                verified: read.crcAndBoundariesVerified,
                completion: read.outcome?.completion,
            },
            delivery,
            accounting,
            retained,
            coverage: [...new Set(coverage)].sort(),
            observedWorkers,
            life,
            viewer,
            transport,
            results,
            collection,
            exportedBytes:
                serial.exportedBytes + (results?.exports.reduce((n, x) => n + x.bytes, 0) ?? 0),
        };
    }
    return {
        cycle,
        ssh,
        drainWorkers,
        dispose() {
            page.off('download', download);
            workers.dispose();
        },
    };
}
