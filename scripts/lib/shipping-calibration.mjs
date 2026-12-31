import { stockControls } from './shipping-sensitivity.mjs';
import assert from 'node:assert/strict';
import { canonicalRecord, reviewSubject, verifyReleaseReview } from './release-review.mjs';
import { memoryMetrics, validateMemoryPolicy } from './memory-assessment.mjs';
import { digest } from './shipping-assessment.mjs';
import { count } from './shipping-operations.mjs';
import { canonicalInput, replayShipping, maxTimeline, archiveFor } from './shipping-proof.mjs';
import { shippingScope, shippingKinds, shippingProfile } from './shipping-workload.mjs';

export const pairNumbers = Array.from({ length: 10 }, (_, i) => i + 1);
export const repository = 'brucerry/embedded-linux-diagnostic-hub';
export const reviewName = (kind, mode) => kind + '-' + mode;
export const calibrationName = (kind, mode, pair) =>
    'shipping-cal-' + reviewName(kind, mode) + '-' + pair;
export const enforcementName = (kind, mode) => 'shipping-enforce-' + reviewName(kind, mode);
export function hostedTitle(kind, mode, pair) {
    return pair
        ? 'Calibrate ' + kind + ' ' + mode + ' pair ' + pair
        : 'Enforce ' + kind + ' ' + mode;
}
export function macInventory(kind, assets) {
    if (!kind.startsWith('darwin-')) return [];
    const zip = archiveFor(kind);
    const list = [zip, zip + '.sha256', 'macos-build-info-' + kind.slice(7) + '.json'].map(
        (name) => {
            const matches = assets.filter((a) => a.name === name);
            assert.equal(matches.length, 1);
            const [a] = matches;
            const { releaseId, assetId, bytes, sha256 } = a;
            assert.match(releaseId, /^[1-9]\d+$/);
            assert.match(assetId, /^[1-9]\d+$/);
            count(bytes, 1);
            assert.match(sha256, /^[0-9a-f]{64}$/);
            assert.deepEqual(a, { releaseId, assetId, name, bytes, sha256 });
            return { releaseId, assetId, name, bytes, sha256 };
        },
    );
    assert.equal(new Set(list.map((a) => a.assetId)).size, 3);
    assert.equal(new Set(list.map((a) => a.releaseId)).size, 1);
    return list;
}
export function unitSelection(input) {
    const { version, sourceCommit, sourceTree, runId, runAttempt, kind, mode, artifacts } = input;
    assert.ok(shippingKinds.includes(kind) && ['normal', 'forced'].includes(mode));
    assert.equal(version, '0.6.0');
    assert.match(runId, /^[1-9]\d+$/);
    assert.equal(runAttempt, '1');
    const draft = macInventory(kind, input.draft);
    for (const { name, bytes, sha256 } of draft)
        assert.deepEqual(
            artifacts.find((row) => row.name === name),
            { name, bytes, sha256 },
        );
    return {
        version,
        sourceCommit,
        sourceTree,
        runId,
        runAttempt,
        kind,
        mode,
        draft,
        artifacts: [...artifacts]
            .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
            .map(({ name, bytes, sha256 }) => ({ name, bytes, sha256 })),
    };
}
function range(rows) {
    assert.ok(rows.length && rows.every(Number.isFinite));
    return { min: Math.min(...rows), max: Math.max(...rows) };
}
function reportObservation(bytes, replayed) {
    const { receipt, statistics, cycles, checks, cl } = replayed;
    const { retired } = cl;
    const {
        totalMs,
        achievedMeasuredMs,
        achievedWarmupMs,
        cycles: completedCycles,
        warmupCycles,
        assessmentIdentity,
    } = receipt;
    const states = {};
    for (const key of new Set(checks.map((x) => x.stateKey))) {
        const group = cycles.filter((c) => c.plan.stateKey === key);
        const counts = group.map((c) => c.owned.listeners);
        states[key] = {
            warm: group.filter((c) => c.plan.phase === 'warmup').length,
            measured: group.filter((c) => c.plan.phase === 'measured').length,
            committedBytes: group[0].plan.diskBytes,
            diskBytes: range(group.map((c) => c.diskBytes)),
            connectedListeners: range(counts.map((c) => c.connected)),
            detachedWeakListeners: range(counts.map((c) => c.detached ?? 0)),
            canvasWeakReferences: range(
                group.map((c) =>
                    Object.entries(c.owned.mounted).reduce(
                        (n, [key, v]) => n + (key.startsWith('canvas-') ? v : 0),
                        0,
                    ),
                ),
            ),
            targetPrograms: range(group.map((c) => c.cache.programs)),
            targetEvents: range(group.map((c) => c.cache.events)),
        };
    }
    return {
        nonce: cl.job.nonce,
        hardware: replayed.binding.hardware,
        assessment: reviewSubject(bytes.assessment),
        timeline: reviewSubject(bytes.timeline),
        closure: reviewSubject(bytes.closure),
        assessmentIdentity,
        totalMs,
        achievedWarmupMs,
        achievedMeasuredMs,
        completedCycles,
        warmupCycles,
        covered: receipt.coverage.length,
        checkpointCount: checks.length,
        actionsMs: cycles.reduce((s, c) => s + c.actionsEnd - c.begun, 0),
        observer: {
            sampled: retired.sampled,
            samples: retired.samples,
            maxGap: retired.maxGap,
            processes: retired.history.length,
        },
        states,
        statistics,
    };
}
function comparable(context) {
    const value = structuredClone(context);
    delete value.config.observer;
    return value;
}
export function expectedHost(job, selection, pair) {
    const { sourceCommit, runId, runAttempt, kind, mode } = selection;
    return {
        repository,
        runId,
        runAttempt,
        jobId: job.id,
        jobKey: pair ? 'calibrate' : 'enforce',
        sourceCommit,
        runner: job.runner,
        draft: selection.draft,
        kind,
        mode,
        purpose: pair ? 'calibration' : 'enforcement',
        pair,
    };
}
export function runnerFor(kind) {
    if (kind === 'darwin-x64') return 'macos-15-intel';
    if (kind === 'darwin-arm64') return 'macos-15';
    return kind === 'win32-x64' ? 'windows-latest' : 'ubuntu-22.04';
}
export function checkHostedJob(job, selection, pair, duration) {
    const { sourceCommit, runId, runAttempt, kind, mode } = selection;
    assert.equal(job.repository, repository);
    assert.equal(job.head, sourceCommit);
    assert.equal(job.runId, runId);
    assert.equal(job.runAttempt, runAttempt);
    assert.match(job.id, /^[1-9]\d+$/);
    assert.equal(job.status, 'completed');
    assert.deepEqual(job.labels, [runnerFor(kind)]);
    assert.ok(typeof job.runner === 'string' && job.runner.length > 0 && job.runner.length < 200);
    assert.equal(job.conclusion, 'success');
    assert.equal(job.title, hostedTitle(kind, mode, pair));
    assert.ok(job.name === job.title || job.name.endsWith(' / ' + job.title));
    assert.equal(
        job.artifact.name,
        pair ? calibrationName(kind, mode, pair) : enforcementName(kind, mode),
    );
    assert.match(job.artifact.id, /^[1-9]\d+$/);
    assert.match(job.artifact.digest, /^sha256:[a-f0-9]{64}$/);
    count(job.artifact.bytes, 1);
    assert.ok(
        Date.parse(job.completed) - Date.parse(job.started) + 1000 >= duration,
        'The service job is shorter than its recorded measurements.',
    );
}
export async function readObservation(read, directory) {
    return {
        assessment: await read(directory + '/assessment.json', 1024 ** 2),
        timeline: await read(directory + '/timeline.jsonl', maxTimeline),
        closure: await read(directory + '/closure.json', 1024 ** 2),
    };
}
export async function buildCalibration(input, source, read) {
    const selection = unitSelection(input);
    const { kind, mode } = selection;
    const rows = [],
        contexts = {},
        seen = new Set();
    function unique(item) {
        assert.ok(!seen.has(item), 'Repeated product measurement or service identity');
        seen.add(item);
    }
    for (const pair of pairNumbers) {
        const dir = 'calibration/' + pair;
        const job = canonicalInput(await read(dir + '/job.json', 16384));
        const row = { pair, job };
        unique(job.id);
        unique(job.artifact.id);
        for (const observer of ['250ms', 'disabled']) {
            const bytes = await readObservation(read, dir + '/' + observer);
            const replay = replayShipping(
                bytes,
                {
                    ...selection,
                    purpose: 'calibration',
                    observer,
                    hosted: expectedHost(job, selection, pair),
                },
                source,
            );
            const result = reportObservation(bytes, replay);
            unique(result.nonce);
            unique(result.timeline.sha256);
            unique(result.closure.sha256);
            const context = replay.context;
            contexts[observer] ??= context;
            assert.deepEqual(
                context,
                contexts[observer],
                'Calibration context changed within a cohort.',
            );
            assert.deepEqual(
                comparable(context),
                comparable(contexts['250ms']),
                'Observer-disabled control did not measure the identical product.',
            );
            row[observer === '250ms' ? 'sampled' : 'disabled'] = result;
        }
        assert.deepEqual(
            row.sampled.hardware,
            row.disabled.hardware,
            'Calibration partners ran on different CPUs or memory.',
        );
        checkHostedJob(job, selection, pair, row.sampled.totalMs + row.disabled.totalMs);
        rows.push(row);
    }
    return {
        schemaVersion: 1,
        kind: 'shipping-calibration-for-review',
        scope: shippingScope(kind),
        profile: shippingProfile,
        selection,
        source,
        contexts,
        hardwareScope: {
            runner: runnerFor(kind),
            system: contexts['250ms'].system,
            matching:
                'Same GitHub-hosted runner label, architecture, OS and image revision, logical CPU count, and physical memory rounded to GiB. Exact model and byte counts are recorded for review, including the final enforcement VM.',
        },
        rows,
        reviewed: false,
        releaseAcceptance: false,
    };
}

// The reviewer supplies the actual ceilings and signs a subject containing both the
// calibration and the resulting exact policy hash. No percentile or fallback is a pass.
export function policySubject(report, ceilings) {
    assert.equal(report.kind, 'shipping-calibration-for-review');
    assert.equal(report.reviewed, false);
    assert.equal(report.releaseAcceptance, false);
    assert.equal(report.rows.length, pairNumbers.length);
    const observed = report.contexts['250ms'];
    const identitySHA256 = digest(observed);
    const calibrationRuns = report.rows.map((r) => r.sampled.timeline.sha256);
    const accounted = new Map();
    for (const row of report.rows) {
        assert.equal(row.sampled.assessmentIdentity, identitySHA256);
        assert.equal(row.disabled.assessmentIdentity, digest(report.contexts.disabled));
        const metrics = new Map();
        for (const stat of row.sampled.statistics) {
            assert.ok(memoryMetrics.includes(stat.metric));
            const selected = ceilings[stat.role]?.[stat.metric];
            assert.ok(selected, 'A measured process metric is missing its independent budget.');
            const { maxDeltaBytes, maxSlopeBytesPerCycle } = selected;
            count(maxDeltaBytes);
            assert.ok(Number.isFinite(maxSlopeBytesPerCycle) && maxSlopeBytesPerCycle >= 0);
            assert.ok(
                stat.maxDelta <= maxDeltaBytes && stat.bytesPerCycle <= maxSlopeBytesPerCycle,
                'A sampled calibration exceeded the independently supplied ceiling.',
            );
            if (!metrics.has(stat.role)) metrics.set(stat.role, new Set());
            metrics.get(stat.role).add(stat.metric);
        }
        if (!accounted.size) for (const [key, set] of metrics) accounted.set(key, set);
        assert.deepEqual(
            metrics,
            accounted,
            'Calibration metric support differed across the samples.',
        );
    }
    assert.deepEqual(Object.keys(ceilings).sort(), observed.scope.roles);
    const roles = {};
    for (const role of observed.scope.roles) {
        assert.ok(accounted.get(role)?.has('rssBytes'));
        const required = memoryMetrics.filter((m) => accounted.get(role).has(m));
        assert.deepEqual(Object.keys(ceilings[role]).sort(), [...required].sort());
        roles[role] = Object.fromEntries(
            required.map((metric) => {
                const { maxDeltaBytes, maxSlopeBytesPerCycle } = ceilings[role][metric];
                assert.deepEqual(ceilings[role][metric], { maxDeltaBytes, maxSlopeBytesPerCycle });
                return [metric, { maxDeltaBytes, maxSlopeBytesPerCycle, calibrationRuns }];
            }),
        );
    }
    const candidate = { reviewed: true, identitySHA256, roles };
    validateMemoryPolicy(candidate, identitySHA256, observed.scope.roles);
    const bytes = canonicalRecord(candidate);
    assert.ok(bytes.length <= 256 * 1024);
    const subject = canonicalRecord({
        schemaVersion: 1,
        kind: 'shipping-policy-decision',
        scope: report.scope,
        kindId: report.selection.kind,
        mode: report.selection.mode,
        runId: report.selection.runId,
        runAttempt: report.selection.runAttempt,
        sourceCommit: report.selection.sourceCommit,
        calibration: reviewSubject(canonicalRecord(report)),
        policy: reviewSubject(bytes),
    });
    return { subject, bytes };
}
export function authorizedPolicy(report, approvedBytes) {
    const data = canonicalInput(approvedBytes);
    const { ceilings, review } = data;
    assert.deepEqual(data, { ceilings, review });
    const { subject, bytes } = policySubject(report, ceilings);
    verifyReleaseReview('memory', review, subject);
    return bytes;
}
export async function consumeUnit(input, source, read) {
    const selection = unitSelection(input);
    const report = await buildCalibration(selection, source, read);
    const raw = await read('review-input.json', 4 * 1024 ** 2);
    assert.ok(
        raw.equals(canonicalRecord(report)),
        'Calibration report differs from the replayed raw controls.',
    );
    const approval = await read('approval.json', 65536);
    const policy = authorizedPolicy(report, approval);
    assert.ok(
        (await read('policy.json', 256 * 1024)).equals(policy),
        'Different policy staged from the one reviewed.',
    );
    const job = canonicalInput(await read('enforcement/job.json', 16384));
    const bytes = await readObservation(read, 'enforcement');
    const replay = replayShipping(
        bytes,
        {
            ...selection,
            purpose: 'enforcement',
            observer: '250ms',
            hosted: expectedHost(job, selection, null),
        },
        source,
        policy,
    );
    assert.deepEqual(
        replay.context,
        report.contexts['250ms'],
        'Runtime profile mismatch in enforcement',
    );
    assert.equal(report.hardwareScope.runner, runnerFor(selection.kind));
    assert.deepEqual(report.hardwareScope.system, replay.context.system);
    const controls = [];
    const seen = new Set([
        replay.cl.job.nonce,
        ...report.rows.flatMap((r) => [r.sampled.nonce, r.disabled.nonce]),
    ]);
    let total = replay.receipt.totalMs;
    let last = replay.cl.completedMs;
    for (const control of stockControls) {
        const bytes = await readObservation(read, 'enforcement/controls/' + control);
        const negative = replayShipping(
            bytes,
            {
                ...selection,
                purpose: 'enforcement',
                observer: '250ms',
                hosted: expectedHost(job, selection, null),
                control,
            },
            source,
            policy,
        );
        const { nonce, deadlineMs, budgetMs } = negative.cl.job;
        assert.ok(!seen.has(nonce));
        seen.add(nonce);
        assert.ok(deadlineMs - budgetMs >= last);
        last = negative.cl.completedMs;
        total += negative.receipt.totalMs;
        assert.deepEqual(negative.context, replay.context);
        assert.deepEqual(negative.binding.hardware, replay.binding.hardware);
        controls.push({ nonce, timeline: negative.cl.timeline, detector: negative.control });
    }
    checkHostedJob(job, selection, null, total);
    assert.ok(
        new Date(job.started).getTime() >=
            Math.max(...report.rows.map((r) => Date.parse(r.job.completed))),
    );
    for (const row of report.rows) {
        assert.notEqual(job.id, row.job.id);
        assert.notEqual(job.artifact.id, row.job.artifact.id);
        for (const k of ['sampled', 'disabled']) {
            assert.notEqual(row[k].nonce, replay.cl.job.nonce);
            assert.notEqual(row[k].timeline.sha256, replay.gc.receiptSHA256);
        }
    }
    return {
        binding: replay.binding,
        context: replay.context,
        gc: replay.gc,
        controls,
        job,
        report: reviewSubject(raw),
        approval: reviewSubject(approval),
    };
}
