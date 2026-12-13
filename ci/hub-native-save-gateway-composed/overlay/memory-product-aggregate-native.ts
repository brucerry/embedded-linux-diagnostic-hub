import {reportFormats,reportNames,timingReceipt,serialTimingReceipt} from './native-cycle-phase-timing.mjs';
import {nativeReadCancelCycle} from './native-read-cancel-cycle';
import { productStartup } from './memory-product-startup';
import { shutdownHistory, rememberProcessRoles } from './memory-product-shutdown';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { privateProfileRegularBytes } from './native-profile-disk.mjs';
import type { CDPSession } from '@playwright/test';
import { createProductNative } from './memory-product-native-host';
import { createProductGateway } from './memory-product-gateway';
import { frozenGatewaySourceDiagnostic } from './memory-product-frozen-gateway-observer';
import {
    exerciseProductNativeSsh,
    type NativeProductSshTrust,
} from './memory-product-native-ssh-ui';
import { exerciseProductSerial } from './memory-product-ui';
import {
    exerciseProductSerialLifecycle,
    type ProductSerialLifecycleCase,
} from './memory-product-serial-lifecycle';
import { exerciseProductResults, resetFilters, resultsView, type ResultsCapture } from './memory-product-results-ui';
import { nativeReadQuotaCycle } from './native-read-quota-cycle';
import { runNativeAggregateSaveCycle } from './aggregate-save-cycle.mjs';
import {
    aggregateSupported,
    aggregateCaptureAccounting,
    aggregateNativeResourceCounts,
    assertDistinctAggregateScopes,
    serialExpectation,
    serialLifecycleCoverage,
    scheduledCatalog,
} from './memory-product-aggregate-contract';
import {
    createAggregateViewerWitness,
    exerciseAggregateHeldViewer,
    produceAggregateCrossPage,
} from './memory-product-aggregate-workloads';
import {
    bindAggregateScope,
    inventoryProductArtifacts,
    sampleAggregateHarness,
} from './memory-product-aggregate-scope';
import { sourceFingerprint, nodeRuntimeIdentity } from './memory-resource-identity';
import { ownerKinds, viewerOwnerKinds, type QualificationDriver } from './memory-resource-core';
import type { ProductViewerWorkers } from './memory-product-viewer-lifecycle';

/** Actual native main/preload/renderer/IPC/capture workload; browser fixtures are never substituted. */
export async function createNativeAggregateDriver(context: {
    lane: string;
    gcMode: string;
    profile: string;
    viewer?: boolean;
    component?: boolean;
    saveDiagnostic?: { token: string; ordinal: number };
    ordinarySizing?: true;
    nativeQuotaEvidenceCycle?: true;
    ownedRecoveryPilot?: true;
    phaseTiming?: true;
    saveDiagnosticPair?: readonly [{token:string;ordinal:1},{token:string;ordinal:2}];
    signal?: AbortSignal;
    workDeadlineMs?: number;
    emit(stage: string, data: unknown): Promise<void>;
}): Promise<QualificationDriver & { inspect(): Promise<unknown> }> {
    const admit = productStartup(context);
    admit();
    assert.equal(context.lane, 'desktop');
    assert.ok(!context.saveDiagnosticPair || !context.saveDiagnostic);
    const rounds = context.saveDiagnosticPair ?? (context.saveDiagnostic ? [context.saveDiagnostic] : []);
    const saveProbeEnabled = rounds.length > 0;
    if(context.ordinarySizing){
        assert.equal(saveProbeEnabled,false);
        assert.equal(context.gcMode,'normal');
        assert.equal(Boolean(context.viewer),false);
    }
    if(context.phaseTiming)assert.equal(context.ownedRecoveryPilot,true);
    if(context.ownedRecoveryPilot){
        assert.equal(context.nativeQuotaEvidenceCycle,true);
        assert.equal(process.env.HUB_TEST_OWNED_EXPORT,'1');
    }
    if(context.nativeQuotaEvidenceCycle){
        assert.equal(context.ordinarySizing,true);
        assert.equal(saveProbeEnabled,false);
    }
    if (saveProbeEnabled || context.ordinarySizing) {
        assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Combined Save diagnostic requires GitHub Actions.');
        assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted', 'Combined Save diagnostic requires a hosted runner.');
        assert.equal(process.platform, 'linux');
        assert.ok((process.getuid?.() ?? 0) > 0);
    }
    if (saveProbeEnabled) {
        assert.ok(rounds.length===1 || (rounds.length===2 && rounds[0].ordinal===1 && rounds[1].ordinal===2));
        assert.equal(new Set(rounds.map(round=>round.token)).size,rounds.length);
        for(const round of rounds){
            assert.match(round.token, /^[0-9a-f]{32}$/);
            assert.ok(Number.isSafeInteger(round.ordinal) && round.ordinal > 0);
        }
    }
    const savedRounds=new Set<number>();
    assert.equal(Boolean(context.component), false);
    assert.ok(['normal', 'forced'].includes(context.gcMode) && path.isAbsolute(context.profile));
    const sourceSHA256 = await sourceFingerprint(path.resolve(import.meta.dirname, '../..'));
    const unsupported = {
        versionchange:
            'The native capture backend has no IndexedDB versionchange. A backend-specific mandatory-case contract requires review; browser receipts cannot qualify it.',
        'export-cancel':
            'The native Results UI has no cancel control while its trusted-main Save/export promise is active. No browser mid-read cancellation substitution is allowed.',
        'export-failure':
            'Native Results held/failure orchestration is not yet composed through the trusted-main Save boundary.',
    };
    const supported = aggregateSupported(Boolean(context.viewer)).filter(
        (id) => !Object.hasOwn(unsupported, id),
    );
    let host: Awaited<ReturnType<typeof createProductNative>> | undefined,
        gateway: Awaited<ReturnType<typeof createProductGateway>> | undefined,
        workers: ProductViewerWorkers | undefined,
        protocol: CDPSession | undefined;
    let closed = false,
        busy = false,
        failed = false,
        ordinal = 200000,
        anchor: string | undefined,
        trust: NativeProductSshTrust | undefined,
        baseline: unknown,
        latestCycle: unknown;
    let memoryScope: NonNullable<QualificationDriver['memoryScope']> = {
        roles: [],
        runtimeIdentity: {},
        unsupported: {
            mandatoryCases:
                'Three native mandatory cases remain explicit; no full qualification or calibration pass.',
        },
    };
    let destroyed = 0;
    async function cold() {
        assert.ok(host);
        await host.page.locator('#root').count();
        baseline = await host.page.evaluate(() =>
            window.memoryProduct.coldBaselineBeforeFirstMount(),
        );
        await context.emit('aggregate-native-cold-baseline', baseline);
    }
    const processRoles = new Map<string, string>();
    async function sample(input?: { quiescent: boolean; forceGc: boolean }) {
        assert.ok(host && gateway);
        assert.ok(!input?.forceGc || context.gcMode === 'forced');
        const rows = [
            await sampleAggregateHarness(Boolean(input?.forceGc)),
            ...(await host.sample(input)),
            ...(await gateway.sample(input)),
        ];
        assert.equal(new Set(rows.map((row) => `${row.pid}/${row.created}`)).size, rows.length);
        rememberProcessRoles(rows, processRoles);
        return rows;
    }
    let teardownTask: Promise<void> | undefined;
    async function teardown() {
        return (teardownTask ??= teardownOnce());
    }
    async function teardownOnce() {
        if (closed) return;
        const errors: unknown[] = [];
        if (host && !host.page.isClosed())
            try {
                await context.emit(
                    'aggregate-native-page-cleanup',
                    await host.page.evaluate(() =>
                        window.memoryProduct.joinAggregatePageOperations(),
                    ),
                );
            } catch (error) {
                errors.push(error);
            }
        if (protocol)
            try {
                await protocol.detach();
            } catch (error) {
                errors.push(error);
            }
        if (gateway)
            try {
                await gateway.close();
                await gateway.assertExited();
            } catch (error) {
                errors.push(error);
            }
        if (host)
            try {
                await host.close();
                await host.assertExited();
            } catch (error) {
                errors.push(error);
            }
        if (workers)
            try {
                workers.dispose();
            } catch (error) {
                errors.push(error);
            }
        if (errors.length)
            throw new AggregateError(errors, 'Native aggregate cleanup is unverified.');
        closed = true;
    }
    try {
        admit();
        host = await createProductNative({
            signal: context.signal,
            workDeadlineMs: context.workDeadlineMs,
            profile: context.profile,
            gcMode: context.gcMode,
            coldStart: true,
            ...(saveProbeEnabled ? { saveFaultMode: 'owned-cycles' as const } : {}),
            ...(context.ordinarySizing ? { frozenDiagnosticRenderer: true as const } : {}),
            ...(context.ownedRecoveryPilot ? { requireOwnedExportJoin:true as const } : {}),
            emit: context.emit,
        });
        admit();
        gateway = await createProductGateway({
            signal: context.signal,
            workDeadlineMs: context.workDeadlineMs,
            profile: path.join(path.dirname(context.profile), 'target-profile'),
            origin: 'http://127.0.0.1:9',
            gcMode: context.gcMode,
            ...(saveProbeEnabled || context.ordinarySizing ? { observerSource: frozenGatewaySourceDiagnostic } : {}),
            emit: context.emit,
        });
        admit();
        workers = (
            await createAggregateViewerWitness(host.page, path.join(host.root, 'dist/assets'))
        ).workers;
        admit();
        protocol = await host.page.context().newCDPSession(host.page);
        admit();
        protocol.on('Runtime.executionContextsCleared', () => {
            destroyed++;
        });
        await protocol.send('Runtime.enable');
        const artifacts = await inventoryProductArtifacts(host.root),
            rows = await sample({ quiescent: false, forceGc: false });
        const scope = await bindAggregateScope(rows, {
            harness: await nodeRuntimeIdentity(),
            gatewayRuntime: gateway.runtimeIdentity,
            sourceSHA256,
            artifacts,
            lane: 'desktop',
            gcMode: context.gcMode,
            sandbox: true,
        });
        memoryScope = {
            roles: scope.roles,
            runtimeIdentity: scope.runtimeIdentity,
            unsupported: memoryScope.unsupported,
        };
        await context.emit('aggregate-native-input-identity', {
            sourceSHA256,
            artifacts,
            scope,
            target: gateway.runtimeIdentity,
        });
        await cold();
        admit();
    } catch (error) {
        try {
            await teardown();
        } catch (cleanup) {
            throw new AggregateError(
                [error, cleanup],
                'Native aggregate startup and cleanup failed.',
            );
        }
        throw error;
    }
    return {
        versions: {
            sourceSHA256,
            lane: 'desktop',
            version: host.version,
            scope: 'actual native aggregate; mandatory backend gaps explicit',
        },
        capabilities: { supported, unsupported },
        memoryScope,
        async cycle(input) {
            assert.ok(!closed && !busy && !failed);
            busy = true;
            try {
                const phases:Record<string,number>={},reports:Record<string,number>={},serialPhases:Record<string,number>={};
                let time=context.phaseTiming?performance.now():0;
                const mark=(name:string)=>{
                    if(context.phaseTiming){const now=performance.now();phases[name]=now-time;time=now;}
                };
                const page = host!.page,
                    coverage = new Set<string>(),
                    count = scheduledCatalog(input.ordinal, input.catalogMode);
                await page.evaluate(() => window.memoryProduct.mount());
                const before = await page.evaluate(() => window.memoryProduct.catalog());
                const commandOrdinal = ordinal++,
                    tail = 'native-aggregate-' + commandOrdinal;
                await page.evaluate(
                    (tail) => window.memoryProduct.serial.configure({ tail }),
                    tail,
                );
                const token = workers!.baseline();
                const serial = await exerciseProductSerial(page, {
                    ordinal: commandOrdinal,
                    payloadBytes: input.payloadBytes,
                    viewer: Boolean(context.viewer),
                    faults: true,
                    isolateSuccessfulSearchTail: true,
                    calibratedPacing:context.phaseTiming?true:undefined,
                    timing:context.phaseTiming?(phase,ms)=>{
                        assert.ok(!(phase in serialPhases));serialPhases[phase]=ms;
                    }:undefined,
                    nativeDownload: host!.download,
                });
                await host!.joinDedicatedWorkers();
                const seen = workers!.since(token);
                await Promise.all(seen.map((row) => row.closed));
                workers!.releaseBaseline(token);
                workers!.retireClosed(seen);
                for (const id of serial.coverage) coverage.add(id);
                const primary = serial.catalog
                    .filter((row) => row.command === 'product-qualification-' + commandOrdinal)
                    .sort((a, b) => a.sequence - b.sequence)
                    .map((row, index): ResultsCapture => ({
                        ...row,
                        state: 'complete',
                        completion: 'prompt-observed',
                        exitCode: null,
                        streams: {
                            serial: serialExpectation(index === 0 ? input.payloadBytes : 64, tail),
                        },
                        readableOutput: serialExpectation(
                            index === 0 ? input.payloadBytes : 64,
                            tail,
                        ),
                    }));
                assert.equal(primary.length, 2);
                mark('serial');
                const saveRound=rounds.find(round=>round.ordinal===input.ordinal);
                if (saveRound) {
                    assert.ok(!savedRounds.has(input.ordinal), 'Save diagnostic round cannot repeat');
                    savedRounds.add(input.ordinal);
                    assert.equal(input.payloadBytes, 262144);
                    const { token } = saveRound;
                    const captureId = primary[0].id;
                    assert.match(captureId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
                    const view = await resultsView(page, 'serial');
                    await resetFilters(view);
                    const clear = view.getByRole('button', {name:'Clear selection',exact:true});
                    if (await clear.isEnabled()) await clear.click();
                    // ID selection does not need a second, debounced content search.
                    await view.locator('.automation-results[aria-busy="false"] tr[data-capture-id="' + captureId + '"] input[type=checkbox]').check({timeout:3500});
                    await view.getByLabel('Export scope', {exact:true}).selectOption('selected');
                    await view.getByLabel('Export format', {exact:true}).selectOption('text');
                    const pid = host!.application.process().pid;
                    assert.ok(pid && pid > 1);
                    const stat = await fs.readFile('/proc/' + pid + '/stat','utf8');
                    const ticks = stat.slice(stat.lastIndexOf(') ') + 2).split(' ')[19];
                    const faultRoot = path.join(path.dirname(context.profile), 'native-downloads', 'save-fault', token);
                    const saveWitness=await runNativeAggregateSaveCycle({
                        host: host!, captureId, challenge: token, faultRoot, pid, ticks,
                    });
                    await context.emit('aggregate-native-save-diagnostic',{...saveWitness,pid,ordinal:input.ordinal});
                    if (await clear.isEnabled()) await clear.click();
                    await resetFilters(view);
                    // Diagnostic evidence must not advertise release qualification.
                }
                const cross = input.ordinal % 8 === 0,
                    extra = await produceAggregateCrossPage(page, ordinal++, cross ? 21 : 1);
                const catalog = await page.evaluate(() => window.memoryProduct.catalog());
                const selected = cross ? [primary[0], extra.produced.at(-1)!] : [primary[0]],
                    scopes = {
                        selected: selected.map((row) => row.id),
                        filtered: primary.map((row) => row.id),
                        all: catalog
                            .filter((row) => row.transport === 'serial')
                            .map((row) => row.id),
                    };
                mark('crossPageSetup');
                assertDistinctAggregateScopes(scopes);
                const results = await exerciseProductResults(page, {
                    transport: 'serial',
                    catalog: catalog.map(
                        (row) =>
                            primary.find((value) => value.id === row.id) ??
                            extra.produced.find((value) => value.id === row.id) ??
                            row,
                    ) as ResultsCapture[],
                    selection: selected,
                    search: { query: tail, expectedIds: primary.map((row) => row.id) },
                    evidenceDirectory: path.join(path.dirname(context.profile), 'native-results'),
                    maxDownloadBytes: 128 * 1024 ** 2,
                    requireCrossPage: cross,
                    clear: 'none',
                    reopen: 'none',
                    nativeDownload: context.phaseTiming?async (format,action)=>{
                        const i=Object.keys(reports).length;
                        assert.equal(format,reportFormats[i]);
                        const start=performance.now();
                        const data=await host!.reportDownload(format,action);
                        reports[reportNames[i]]=performance.now()-start;
                        return data;
                    }:host!.reportDownload,
                    nativeRefusal: host!.reportRefusal,
                });
                assertDistinctAggregateScopes(scopes, {
                    selected: results.exports[0].captureIds!,
                    filtered: results.exports[4].captureIds!,
                    all: results.exports[5].captureIds!,
                });
                for (const format of ['json', 'csv', 'markdown', 'text'])
                    coverage.add('export-' + format);
                mark('results');
                if(context.nativeQuotaEvidenceCycle && input.phase==='measured' && [0,1].includes(input.ordinal)){
                    if(context.ownedRecoveryPilot) {
                        const cancelReceipt=await nativeReadCancelCycle(host!,primary[1]);
                        await context.emit('aggregate-native-cancel-cycle-evidence-only',{...cancelReceipt,ordinal:input.ordinal,captureId:primary[1].id});
                    }
                    const quotaReceipt=await nativeReadQuotaCycle(host!,primary[1]);
                    await context.emit('aggregate-native-read-quota-cycle-evidence-only',{...quotaReceipt,ordinal:input.ordinal,captureId:primary[1].id});
                }
                mark('recovery');
                if (cross) coverage.add('search-page-offscreen-selection');
                if (input.ordinal % 8 === 0) {
                    const held = await exerciseAggregateHeldViewer(page, {
                        ordinal: ordinal++,
                        viewer: Boolean(context.viewer),
                        workers: workers!,
                        visibility: (hidden) => host!.visibility(hidden),
                        emit: context.emit,
                    });
                    for (const id of held.coverage) coverage.add(id);
                }
                mark('viewer');
                const names = Object.keys(serialLifecycleCoverage) as ProductSerialLifecycleCase[],
                    name = names[input.ordinal % names.length];
                const lifecycle = await exerciseProductSerialLifecycle(page, {
                    ordinal: ordinal++,
                    cases: [name],
                    emit: context.emit,
                });
                assert.equal(lifecycle.receipts.length, 1);
                for (const id of serialLifecycleCoverage[name]) coverage.add(id);
                mark('serialLifecycle');
                const ssh = await exerciseProductNativeSsh(page, gateway!, {
                    ordinal: ordinal++,
                    payloadBytes: 65536,
                    snapshot: host!.snapshot,
                    previousTrust: trust,
                    afterReload: async () => {
                        await cold();
                        await page.evaluate(() => window.memoryProduct.mount());
                    },
                    scenarios: [
                        'stream',
                        'manual-pty',
                        ...(input.ordinal % 4 === 2 ? ['server-loss-rearm' as const] : []),
                        ...(input.ordinal % 4 === 3 ? ['client-reload-rearm' as const] : []),
                    ],
                    emit: context.emit,
                });
                trust = ssh.trust;
                coverage.add('stdout-stderr');
                coverage.add('manual-pty-separate');
                coverage.add('transport-switch');
                if (input.ordinal % 4 === 2) coverage.add('server-loss');
                if (input.ordinal % 4 === 3) coverage.add('client-loss');
                mark('ssh');
                const all = await page.evaluate(() => window.memoryProduct.catalog()),
                    accounting = aggregateCaptureAccounting(before, all);
                anchor ??= all.find(
                    (row) =>
                        row.state === 'complete' &&
                        row.transport === 'serial' &&
                        row.committedBytes < 4096,
                )?.id;
                assert.ok(anchor && all.some((row) => row.id === anchor));
                const keep = [
                    anchor,
                    ...all
                        .filter(
                            (row) =>
                                row.id !== anchor &&
                                row.state === 'complete' &&
                                row.committedBytes < 4096,
                        )
                        .map((row) => row.id),
                ].slice(0, count);
                assert.equal(keep.length, count);
                await page.evaluate(
                    (ids) => window.memoryProduct.deleteCaptures(ids),
                    all.filter((row) => !keep.includes(row.id)).map((row) => row.id),
                );
                await page.evaluate(() => window.memoryProduct.joinAggregatePageOperations());
                const epoch = destroyed;
                await page.reload();
                await page.waitForFunction(() => Boolean(window.memoryProduct));
                assert.ok(
                    destroyed > epoch,
                    'Native old renderer realm was not actually destroyed.',
                );
                const reopened = await page.evaluate(() => window.memoryProduct.catalog());
                assert.deepEqual(reopened.map((row) => row.id).sort(), [...keep].sort());
                await page.evaluate(() => window.memoryProduct.closeRepository());
                await page.reload();
                await page.waitForFunction(() => Boolean(window.memoryProduct));
                await cold();
                coverage.add('clear-reopen');
                coverage.add('reload');
                coverage.add(
                    input.catalogMode === 'constant'
                        ? 'constant-catalog'
                        : 'bounded-growing-catalog',
                );
                for (const id of coverage)
                    assert.ok(supported.includes(id as never), 'Unadvertised native case: ' + id);
                assert.deepEqual(host!.errors(), []);
                let diskBytes = 0;
                async function disk(directory: string) {
                    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
                        assert.ok(!entry.isSymbolicLink());
                        const file = path.join(directory, entry.name);
                        if (entry.isDirectory()) await disk(file);
                        else diskBytes += (await fs.stat(file)).size;
                    }
                }
                if (saveProbeEnabled || context.nativeQuotaEvidenceCycle) {
                    const pid = host!.application.process().pid;
                    assert.ok(pid && pid > 1);
                    const witness = await privateProfileRegularBytes(context.profile,{
                        pid, hostname:os.hostname(), tempRoot:path.resolve(os.tmpdir()),
                    });
                    diskBytes=witness.bytes;
                    await context.emit('aggregate-native-regular-profile-bytes',{
                        bytes:diskBytes, ipcLinkKinds:witness.ipcLinks, followedLinks:0,
                    });
                } else await disk(context.profile);
                latestCycle = {
                    input,
                    coverage: [...coverage],
                    accounting,
                    keep,
                    ssh,
                    results,
                    lifecycle,
                    diskBytes,
                };
                await context.emit('aggregate-native-cycle', latestCycle);
                if(context.phaseTiming){
                    mark('cleanup');
                    await context.emit('aggregate-native-phase-timing',{
                        ...timingReceipt(input.ordinal,phases,reports),serialMs:serialTimingReceipt(serialPhases,phases.serial),serialPacing:serial.pacing,
                    });
                }
                return {
                    coverage: [...coverage],
                    capturedBytes: accounting.committedBytes,
                    exportedBytes:
                        serial.exportedBytes +
                        results.exports.reduce((sum, row) => sum + row.bytes, 0),
                    diskBytes,
                    diskRecords: keep.length,
                    cache: {
                        referenceId: anchor,
                        observedCaptureBytes:
                            accounting.observedBytes ?? 'unavailable; per-capture nulls retained',
                        knownObservedCaptureSubtotal: accounting.knownObservedSubtotal,
                        createdCaptureRecords: accounting.createdRecords,
                        diskPrecision:
                            saveProbeEnabled
                                ? 'Private-profile regular file sizes; browser IPC links separately identified and not followed.'
                                : 'Actual private-profile logical file sizes, includes intentional cache and metadata.',
                    },
                };
            } catch (error) {
                failed = true;
                await context.emit('aggregate-native-cycle-failed', {
                    primary: String(error),
                    stack: error instanceof Error ? error.stack : null,
                });
                throw error;
            } finally {
                busy = false;
            }
        },
        sampleProcesses: sample,
        async sampleShutdownProcesses() {
            return shutdownHistory(
                [
                    await sampleAggregateHarness(false),
                    ...(host ? await host.sampleProcessHistory() : []),
                    ...(gateway ? await gateway.sampleProcessHistory() : []),
                ],
                processRoles,
            );
        },
        async snapshotOwners(stage) {
            if (closed)
                return Object.fromEntries(
                    [...new Set([...ownerKinds, ...(context.viewer ? viewerOwnerKinds : [])])].map(
                        (key) => [key, 0],
                    ),
                );
            assert.ok(host && gateway);
            const page = await host.page.evaluate(() => ({
                    operation: window.memoryProduct.ownership(),
                    ledger: window.memoryProduct.ledgerDelta(),
                })),
                main = await host.snapshot(),
                remote = await gateway.snapshotOwners();
            const counts: Record<string, number> = {
                ...page.operation.owners,
                ...aggregateNativeResourceCounts(main),
            };
            for (const kind of ['writer', 'reader', 'pin', 'export', 'rpc', 'cleanup']) {
                const value = main.capture?.owners[kind];
                if (typeof value !== 'number')
                    throw Error('Actual native capture owner missing: ' + kind);
                counts[kind] += value;
            }
            const add = (...kinds: string[]) =>
                page.ledger.added.filter((row) => kinds.includes(row.kind)).length;
            counts.listenerDelta = add('event-listener');
            counts.timerDelta = add('timeout', 'interval');
            counts.databaseConnectionDelta = add('idb-connection');
            if (context.viewer)
                Object.assign(counts, {
                    raf: add('animation-frame'),
                    observer: add('resize-observer', 'mutation-observer'),
                    pointerCapture: add('pointer-capture'),
                    worker: add('worker'),
                    canvas: add('canvas'),
                    blobUrl: add('object-url'),
                    pdfWindow: host.page
                        .context()
                        .pages()
                        .filter((page) => page !== host!.page && !page.isClosed()).length,
                });
            counts.nativeSshOperations =
                main.ssh.pendingOperations +
                main.ssh.streams.currentStates +
                main.ssh.streams.retiringStates +
                main.ssh.streams.readers +
                main.ssh.streams.pendingAcks;
            counts.gatewayOperations =
                remote.product.httpBodyReaders +
                remote.product.inFlight +
                remote.product.pendingConnections +
                remote.product.ownedSessions +
                remote.product.retiringSessions;
            counts.targetResources = Object.values(remote.target.owners).reduce(
                (sum, value) => sum + value,
                0,
            );
            await context.emit('aggregate-native-raw-owners', {
                stage,
                page,
                main,
                remote,
                counts,
            });
            return counts;
        },
        teardown,
        async assertDescendantsExited() {
            assert.ok(closed);
            await host!.assertExited();
            await gateway!.assertExited();
        },
        async inspect() {
            return {
                sourceSHA256,
                supported,
                unsupported,
                memoryScope,
                baselineAudit: baseline,
                latestCycle,
                busy,
                failed,
                closed,
            };
        },
    };
}
