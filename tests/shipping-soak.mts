import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { shippingHost } from './fixtures/shipping-host.mts';
import { runtimeBinaries } from './fixtures/shipping-binaries.mts';
import {
    processTable,
    monitorPids,
    nodeMemory,
    type Sample,
} from './fixtures/shipping-processes.mts';
import {
    productJob,
    productClock,
    ProductRunOwner,
    observeProductOwner,
} from './fixtures/memory-product-owner';
import { nodeRuntimeIdentity, sourceFingerprint } from './fixtures/memory-resource-identity';
import { shippingSource } from '../scripts/lib/shipping-source.mjs';
import {
    phaseCount,
    planShippingCycle,
    shippingWeight,
    shippingCases,
    shippingLane,
    shippingKinds,
} from '../scripts/lib/shipping-workload.mjs';
import {
    digest,
    assessmentContext,
    validateSampleSeries,
    calibrationStatistics,
} from '../scripts/lib/shipping-assessment.mjs';
import { validateDeclaredMemoryScope } from './fixtures/memory-resource-policy';
import { MemoryAssessment, validateMemoryPolicy } from '../scripts/lib/memory-assessment.mjs';
import {
    PRODUCT_SOAK_TIMING,
    validateSoakMeasurementWindow,
} from '../scripts/lib/product-soak-contract.mjs';
import {
    controlWarmups,
    stockControls,
    controlPlan,
    verifySensitivity,
} from '../scripts/lib/shipping-sensitivity.mjs';
import { stagedAssetHash } from './fixtures/staged-workload';

const [kind, mode, purpose, observer, assetArg, outputArg, exeArg, rawJob] = process.argv.slice(2);
assert.ok(shippingKinds.includes(kind));
assert.ok(mode === 'normal' || mode === 'forced');
assert.ok(['preflight', 'calibration', 'enforcement'].includes(purpose));
assert.ok(observer === '250ms' || observer === 'disabled');
const preflight = purpose === 'preflight',
    enforce = purpose === 'enforcement',
    sampled = observer === '250ms';
assert.ok(!enforce || sampled);
const control = process.env.HUB_CONTROL ?? null;
assert.ok(
    control === null || ((enforce || preflight) && sampled && stockControls.includes(control)),
);
assert.ok(outputArg && assetArg);
const output = path.resolve(outputArg);
const timeline = path.join(output, 'timeline.jsonl');
const commit = process.env.HUB_CANDIDATE!;
const runId = process.env.GITHUB_RUN_ID!,
    runAttempt = process.env.GITHUB_RUN_ATTEMPT!;
assert.match(commit, /^[a-f0-9]{40}$/);
assert.match(runId, /^[1-9]\d+$/);
assert.equal(runAttempt, '1');
const gc = mode === 'forced';
const hosted = JSON.parse(await fs.readFile('validation/shipping/hosted.json', 'utf8'));
assert.deepEqual(hosted, {
    repository: 'brucerry/embedded-linux-diagnostic-hub',
    runId,
    runAttempt,
    jobId: hosted.jobId,
    jobKey: process.env.GITHUB_JOB,
    sourceCommit: commit,
    runner: process.env.RUNNER_NAME,
    draft: hosted.draft,
    kind,
    mode,
    purpose,
    pair: purpose === 'calibration' ? Number(process.env.HUB_PAIR) : null,
});
assert.match(hosted.jobId, /^[1-9]\d+$/);
const here = fileURLToPath(import.meta.url);
async function durable(file: string, data: unknown) {
    const stream = await fs.open(file, 'wx', 0o600);
    try {
        await stream.writeFile(JSON.stringify(data) + '\n');
        await stream.sync();
    } finally {
        await stream.close();
    }
}
async function child(owner: ProductRunOwner) {
    const job = owner.job;
    console.log(kind, mode, purpose, observer, control ?? 'positive', 'acquiring runtime');
    const asset = await fs.realpath(assetArg);
    const sha256 = process.env.HUB_STAGED_SHA256!;
    assert.match(sha256, /^[a-f0-9]{64}$/);
    const taskRoot = await fs.realpath(
        await fs.mkdtemp(
            path.join(process.platform === 'linux' ? '/tmp' : os.tmpdir(), 'hub-soak-'),
        ),
    );
    const table = await processTable();
    const log = await fs.open(timeline, 'wx', 0o600);
    let bytes = 0;
    const emit = async (stage: string, data: unknown) => {
        const line = Buffer.from(JSON.stringify({ time: productClock.now(), stage, data }) + '\n');
        bytes += line.length;
        assert.ok(bytes <= 67108864 && line.length < 1048576);
        await log.writeFile(line);
        await log.sync();
    };
    const checkpointRows: any[] = [];
    const covered = new Set<string>();
    const started = job.deadlineMs - job.budgetMs;
    let host: Awaited<ReturnType<typeof shippingHost>> | undefined;
    let released: unknown;
    let failure: unknown, summary: Record<string, unknown> | undefined;
    try {
        const source = await shippingSource(commit);
        assert.equal(
            source.sourceSHA256,
            await sourceFingerprint('.'),
            'A generated or changed file is in the composed source tree.',
        );
        const harness = await nodeRuntimeIdentity();
        assert.equal(typeof global.gc, gc ? 'function' : 'undefined');
        assert.equal(process.env.NODE_OPTIONS ?? '', '');
        const system = {
            platform: process.platform,
            arch: process.arch,
            release: os.release(),
            image: process.env.ImageOS ?? 'unreported',
            revision: process.env.ImageVersion,
            logicalProcessors: os.cpus().length,
            memoryGiB: Math.round(os.totalmem() / 1024 ** 3),
            environment: process.env.RUNNER_ENVIRONMENT,
        };
        const tableRow = (await table.read()).find((r) => r.pid === process.pid);
        assert.ok(tableRow?.created);
        const production = await owner.run(() =>
            shippingHost({
                kind,
                mode: gc ? 'forced' : 'normal',
                asset,
                sha256,
                executable: exeArg || undefined,
                directory: taskRoot,
                sampled,
                read: table.read,
            }),
        );
        host = production;
        owner.bind({
            async teardown() {
                released = await production.close();
            },
            async assertDescendantsExited() {
                assert.ok(released);
            },
        });
        const policyBytes = enforce ? await fs.readFile(process.env.HUB_SHIPPING_POLICY!) : null;
        const policySHA256 = policyBytes ? digest(policyBytes) : null;
        if (enforce) assert.equal(policySHA256, process.env.HUB_SHIPPING_POLICY_SHA256);
        let spawnedBinding: unknown;
        let assessment: MemoryAssessment | undefined,
            assessmentIdentity = '';
        let images: Awaited<ReturnType<typeof runtimeBinaries>> | undefined;
        const start = performance.now();
        async function perform(plan: ReturnType<typeof planShippingCycle>, target: number) {
            const { phase, ordinal } = plan;
            const trace = (step: string) =>
                console.log(
                    kind,
                    mode,
                    purpose,
                    phase,
                    ordinal,
                    step,
                    Math.ceil((performance.now() - start) / 1000) + 's',
                );
            const begun = performance.now();
            const work = await owner.run(() => production.cycle(plan, trace));
            const actionsEnd = performance.now();
            if (target > actionsEnd)
                await owner.run(() =>
                    wait(target - actionsEnd, undefined, { signal: owner.signal }),
                );
            const checkpoint = await owner.run(() => production.checkpoint());
            if (gc) {
                global.gc!();
                await new Promise<void>((done) => setImmediate(done));
                global.gc!();
            }
            const current = (await table.read()).find((r) => r.pid === process.pid);
            assert.ok(current && current.created === tableRow!.created && current.rssBytes);
            const processes: Sample[] = [
                nodeMemory(
                    process.pid,
                    current.created,
                    'controller-target',
                    process.memoryUsage(),
                    current.rssBytes,
                ),
                ...checkpoint.processes,
            ];
            if (!images) {
                images = await runtimeBinaries(processes, table.read);
                const binding = {
                    hosted,
                    hardware: {
                        cpu: [...new Set(os.cpus().map((c) => c.model.trim()))].sort(),
                        memory: os.totalmem(),
                    },
                    source,
                    kind,
                    mode,
                    observer,
                    runId,
                    runAttempt,
                    harness,
                    system,
                    host: production.identity,
                    images,
                };
                spawnedBinding = binding;
                await emit('shipping-start', {
                    control,
                    schemaVersion: 1,
                    job,
                    purpose,
                    controller: process.pid,
                    binding,
                    start,
                });
                const context = assessmentContext(binding);
                validateDeclaredMemoryScope(context.scope);
                assessmentIdentity = digest(context);
                if (policyBytes) {
                    const policy = JSON.parse(policyBytes.toString('utf8'));
                    validateMemoryPolicy(policy, assessmentIdentity, context.scope.roles);
                    assessment = new MemoryAssessment(policy);
                }
                const assessmentData = {
                    context,
                    assessmentIdentity,
                    mode: enforce
                        ? 'reviewed-policy-enforcement'
                        : preflight
                          ? 'nonqualifying-preflight'
                          : 'unreviewed-product-calibration',
                };
                await durable(path.join(output, 'assessment.json'), assessmentData);
                await emit('assessment-context', assessmentData);
            }
            validateSampleSeries(images, processes, kind);
            const { stateKey, diskRecords } = plan;
            const diskBytes = checkpoint.disk.usageBytes;
            const cache = {
                precision: checkpoint.disk.precision,
                anchor: work.anchor,
                committedBytes: plan.diskBytes,
            };
            const row = { phase, ordinal, stateKey, diskBytes, cache, processes };
            const { processes: observed, ...quiescence } = checkpoint;
            const ended = performance.now();
            assert.ok(ended >= begun);
            await emit('shipping-cycle', { begun, actionsEnd, ended, work, quiescence });
            await emit('quiescent-checkpoint', row);
            checkpointRows.push(row);
            if (phase === 'warmup') assessment?.warm(processes, stateKey);
            else assessment?.observe(processes, stateKey);
            if (phase === 'measured' || preflight) for (const c of work.coverage) covered.add(c);
            await emit(phase === 'warmup' ? 'warmup-cycle' : 'measured-cycle', {
                ordinal,
                diskRecords,
                diskBytes,
                cache,
                coverage: work.coverage,
                capturedBytes: work.accounting.committedBytes,
                exportedBytes: work.exportedBytes,
            });
            trace('completed');
            assert.ok(productClock.now() < job.deadlineMs - job.reserveMs);
        }
        async function phaseRun(
            phase: 'warmup' | 'measured',
            phaseStart: number,
            duration: number,
        ) {
            const plans = Array.from({ length: phaseCount[phase] }, (_, i) =>
                planShippingCycle(kind, phase, i),
            );
            const total = plans.reduce((n, p) => n + shippingWeight(kind, p), 0);
            let position = 0;
            for (const plan of plans) {
                position += shippingWeight(kind, plan);
                // Wait only within an open, productive cycle. Its GC, idle memory,
                // ownership and durable inventory are all captured after the wait.
                await perform(plan, phaseStart + (duration * position) / total);
                if (phase === 'measured')
                    assert.ok(
                        performance.now() - phaseStart <= PRODUCT_SOAK_TIMING.measuredDeadlineMs,
                    );
            }
        }
        let window, times;
        if (control) {
            for (const index of controlWarmups)
                await perform(planShippingCycle(kind, 'warmup', index), 0);
        } else if (preflight) {
            // Every case on the shipped files, without any qualification or duration claim.
            for (const i of [
                100, 101, 109, 107, 1, 3, 5, 7, 11, 13, 15, 17, 14, 18, 9, 23, 25, 102, 4,
            ])
                await perform(
                    planShippingCycle(kind, i >= 100 ? 'warmup' : 'measured', i % 100),
                    0,
                );
        } else {
            await phaseRun('warmup', start, PRODUCT_SOAK_TIMING.warmupMs + 250);
            const warmupEndMs = performance.now(),
                measuredStartMs = performance.now();
            await phaseRun('measured', measuredStartMs, PRODUCT_SOAK_TIMING.measuredMs + 250);
            window = {
                schemaVersion: 1,
                clock: 'process-performance-now/v1',
                warmupStartMs: start,
                warmupEndMs,
                measuredStartMs,
                measuredEndMs: performance.now(),
                completedCycles: phaseCount.measured,
            };
            times = validateSoakMeasurementWindow(window);
            await emit('measurement-window', window);
        }
        assert.ok(images);
        if (control) {
            const plan = controlPlan(kind, control);
            const image = images.find((i) => i.role === plan.role);
            assert.ok(image);
            const observation: any = { plan, pid: image.pid, created: image.created };
            if (plan.metric) {
                observation.points = [];
                try {
                    for (let n = 0; n < plan.steps!; n++) {
                        const retainedMiB = await owner.run(() =>
                            production.retainedAllocation(
                                control,
                                plan.role,
                                plan.chunkMiB!,
                                false,
                            ),
                        );
                        const current = await owner.run(() => production.checkpoint());
                        const sample = current.processes.find((p) => p.pid === image.pid);
                        observation.points.push({ retainedMiB, sample, checkpoint: current });
                    }
                } finally {
                    observation.releasedMiB = await owner.run(() =>
                        production.retainedAllocation(control, plan.role, plan.chunkMiB!, true),
                    );
                }
            } else
                Object.assign(
                    observation,
                    await owner.run(() => production.retainedOwner(control)),
                );
            const restored = await owner.run(() => production.checkpoint());
            validateSampleSeries(
                images.filter((i) => i.role !== 'controller-target'),
                restored.processes,
                kind,
            );
            const result = verifySensitivity(
                spawnedBinding,
                control,
                checkpointRows,
                policyBytes ? JSON.parse(policyBytes.toString('utf8')) : null,
                assessmentIdentity,
                observation,
            );
            await emit('retention-control', { observation, result, restored });
            summary = {
                status: enforce ? 'expected-negative-detected' : 'nonqualifying-control',
                control,
                assessmentIdentity,
                policySHA256,
                failure: null,
            };
        } else {
            assert.deepEqual(
                [...covered].sort(),
                shippingCases(kind),
                'Required product workload coverage differs.',
            );
            const memory = assessment
                ? {
                      status: 'passed-reviewed-metrics',
                      assessmentIdentity,
                      policySHA256,
                      metrics: assessment.finish(),
                      unqualifiedMetrics: assessment.unqualifiedMetrics(),
                  }
                : preflight
                  ? { status: 'preflight' }
                  : {
                        status: 'unreviewed-product-calibration',
                        statistics: calibrationStatistics(checkpointRows),
                    };
            summary = {
                status: enforce
                    ? 'passed-reviewed-memory-scope'
                    : preflight
                      ? 'nonqualifying-preflight'
                      : 'collected-product-calibration-evidence',
                lane: shippingLane(kind),
                gcMode: mode,
                sourceSHA256: source.sourceSHA256,
                adapterHash: source.adapterHash,
                assessmentIdentity,
                policySHA256,
                achievedWarmupMs: times?.achievedWarmupMs,
                achievedMeasuredMs: times?.achievedMeasuredMs,
                cycles: preflight
                    ? checkpointRows.filter((r) => r.phase === 'measured').length
                    : phaseCount.measured,
                warmupCycles: checkpointRows.filter((r) => r.phase === 'warmup').length,
                measurementWindow: window,
                coverage: [...covered].sort(),
                missing: [],
                memory,
                failure: null,
            };
        }
        assert.deepEqual(
            await runtimeBinaries(checkpointRows.at(-1).processes, table.read),
            images,
        );
        owner.assertAdmissible();
        assert.deepEqual(await shippingSource(commit), source);
    } catch (error) {
        failure = error;
        console.error('Product run failed:', safeError(error));
        signalFailure('Product workload failed', error);
    }
    let durableEnd = false;
    try {
        process.send!({ nonce: job.nonce, kind: 'shutdown-start' });
        console.log(kind, mode, observer, 'joining product owners');
        const joined = await owner.join();
        console.log(kind, mode, observer, 'product owners joined');
        await table.close();
        await fs.rm(taskRoot, { recursive: true, force: true, maxRetries: 3 });
        await assert.rejects(fs.lstat(taskRoot), { code: 'ENOENT' });
        await emit('shutdown', {
            released,
            joined,
            profileRemoved: true,
            observedMs: productClock.now(),
        });
        if (failure || !host || !summary) await emit('invalid', { failure: safeError(failure) });
        else await emit('receipt', { ...summary, totalMs: productClock.now() - started });
        await log.sync();
        await log.close();
        durableEnd = true;
    } finally {
        if (durableEnd) owner.finish(true);
        else owner.hold('Missing durable product evidence or unresolved lifetime.');
    }
    if (failure) throw failure;
    if (control && enforce) process.exitCode = 1;
}

function safeError(error: unknown) {
    const raw = error instanceof Error ? error.stack : String(error);
    return (raw ?? 'unknown')
        .replace(/https?:\/\/\S+/g, '[local-endpoint]')
        .replace(/(Bearer|token|password)[^,\n]*/gi, '[private]')
        .replace(/\/api\/sessions\/[^\s/]+/g, '/api/sessions/[private]')
        .slice(0, 3000);
}

function signalFailure(title: string, error: unknown) {
    // A retained owner can outlive the work deadline. Publish a location-only
    // annotation while its journal and the process tree remain in custody.
    const location = safeError(error).match(/(?:tests|scripts)[\\/][a-zA-Z0-9.\\/_-]+:\d+:\d+/);
    if (process.env.GITHUB_ACTIONS === 'true')
        console.error(
            '::error title=' +
                title +
                '::' +
                kind +
                ' ' +
                mode +
                ' ' +
                observer +
                ' ' +
                (location?.[0] ?? 'process supervision'),
        );
}

async function supervise() {
    const job = productJob();
    const marker = path.join(os.tmpdir(), 'hub-exclusive-shipping-soak.lock');
    const table = await processTable();
    await durable(marker, job);
    await fs.mkdir(output, { recursive: false });
    const argv = [
        ...(gc ? ['--expose-gc'] : []),
        '--import',
        'tsx',
        here,
        ...process.argv.slice(2),
        ...(process.argv.length === 8 ? [''] : []),
        JSON.stringify(job),
    ];
    const worker = spawn(process.execPath, argv, {
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        windowsHide: true,
    });
    const observed = observeProductOwner(worker, job);
    const stops = { shutdown: false, stdout: false, stderr: false };
    for (const name of ['stdout', 'stderr'] as const) {
        let bytes = 0;
        const stream = worker[name]!;
        stream.on('data', (raw: Buffer) => {
            bytes += raw.length;
            if (bytes <= 2 * 1024 ** 2) process[name].write(raw);
            else observed.abort('Shipping journal limit exceeded.');
        });
        stream.once('end', () => {
            stops[name] = true;
        });
    }
    const stop = () => observed.abort('Product supervisor interrupted.');
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
    assert.ok(worker.pid);
    let requested = false;
    worker.on('message', (event: any) => {
        if (event?.nonce !== job.nonce || event.kind !== 'shutdown-start' || requested)
            observed.abort('Unexpected IPC message.');
        else {
            requested = true;
            history?.shutdown();
            stops.shutdown = true;
        }
    });
    let history: Awaited<ReturnType<typeof monitorPids>> | undefined;
    history = await monitorPids([worker.pid], table.read, sampled);
    if (requested) history.shutdown();
    const outcome = await observed.outcome;
    console.log(kind, mode, observer, 'worker observation settled');
    if (!outcome.closeObserved) throw Error('Owner pipe closure is unknown.');
    const retired = await history.join();
    await table.close();
    process.off('SIGTERM', stop);
    process.off('SIGINT', stop);
    const record = {
        schemaVersion: 1,
        kind: 'shipping-process-closure',
        hosted,
        job,
        purpose,
        observer,
        control,
        outcome,
        stops,
        retired,
        timeline: await stagedAssetHash(timeline),
        source: await shippingSource(commit),
        completedMs: productClock.now(),
    };
    await durable(path.join(output, 'closure.json'), record);
    console.log(kind, mode, observer, 'recorded process closure');
    await fs.unlink(marker);
    assert.ok(record.completedMs < job.deadlineMs);
    assert.ok(
        outcome.spawnObserved &&
            outcome.exitObserved &&
            outcome.closeObserved &&
            !outcome.error &&
            !outcome.timedOut &&
            !outcome.terminationRequested &&
            outcome.code === (control && enforce ? 1 : 0) &&
            outcome.closeCode === (control && enforce ? 1 : 0) &&
            outcome.signal === null &&
            outcome.closeSignal === null &&
            Object.values(stops).every(Boolean),
        'Invalid outer observation.',
    );
}

async function main() {
    if (!rawJob) {
        assert.ok(!process.connected);
        await supervise();
        return;
    }
    assert.ok(process.connected);
    const owner = new ProductRunOwner(productJob(rawJob));
    try {
        await child(owner);
    } catch (error) {
        if (!owner.snapshot().completed) owner.hold(error);
        throw error;
    }
}
main().catch((error) => {
    signalFailure('Shipping observation invalid', error);
    console.error(safeError(error));
    process.exitCode = 1;
});
