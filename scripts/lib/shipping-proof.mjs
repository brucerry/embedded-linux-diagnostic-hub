import { controlWarmups, stockControls, verifySensitivity } from './shipping-sensitivity.mjs';
// Replay the raw worker journal and the different process that actually waited on it.
// A preflight can never satisfy this interface when calibration or enforcement is expected.
import assert from 'node:assert/strict';
import path from 'node:path';
import { readBoundedReceiptBytes } from './bounded-receipt-json.mjs';
import { canonicalRecord, reviewSubject } from './release-review.mjs';
import { MemoryAssessment, validateMemoryPolicy } from './memory-assessment.mjs';
import { validateSoakMeasurementWindow, PRODUCT_SOAK_TIMING } from './product-soak-contract.mjs';
import {
    assessmentContext,
    calibrationStatistics,
    validateSampleSeries,
    digest,
} from './shipping-assessment.mjs';
import {
    shippingLane,
    shippingCases,
    phaseCount,
    shippingWeight,
    planShippingCycle,
} from './shipping-workload.mjs';
import { count, hash, uuid, replayOperations } from './shipping-operations.mjs';
import { checkShutdown, checkQuiescence } from './shipping-closure.mjs';

export const maxTimeline = 64 * 1024 ** 2;
export const modeNames = ['normal', 'forced'];
export const archiveFor = (kind) =>
    ({
        'win32-x64': 'Diagnostic-Hub.exe',
        'linux-folder': 'Diagnostic-Hub-linux-x64.tar.gz',
        'linux-appimage': 'Diagnostic-Hub-linux-x64.AppImage',
        'darwin-x64': 'Diagnostic-Hub-macos-x64.zip',
        'darwin-arm64': 'Diagnostic-Hub-macos-arm64.zip',
        gateway: 'Diagnostic-Hub-Gateway-0.6.0.tar.gz',
        web: 'Diagnostic-Hub-Web-0.6.0.zip',
    })[kind] ?? 'Diagnostic-Hub-Web-0.6.0.zip';

export function canonicalInput(raw) {
    const result = JSON.parse(
        new TextDecoder('utf8', { fatal: true, ignoreBOM: true }).decode(raw),
    );
    assert.ok(raw.equals(canonicalRecord(result)), 'Require canonical evidence bytes.');
    return result;
}
export function validateBinding(b, expected, source) {
    const { kind, mode, observer, runId, runAttempt, host, harness, images, system } = b;
    assert.equal(runAttempt, '1');
    assert.match(runId, /^[1-9]\d+$/);
    assert.equal(source.commit, expected.sourceCommit);
    assert.equal(source.tree, expected.sourceTree);
    assert.deepEqual(b.source, source);
    assert.equal(expected.version, '0.6.0');
    for (const key of ['kind', 'mode', 'runId', 'runAttempt', 'observer'])
        assert.equal(b[key], expected[key]);
    const context = assessmentContext(b);
    const native = shippingLane(kind) === 'desktop';
    const platform = kind.startsWith('darwin-')
        ? 'darwin'
        : kind === 'win32-x64'
          ? 'win32'
          : 'linux';
    const arch = kind === 'darwin-arm64' ? 'arm64' : 'x64';
    const paths = platform === 'win32' ? path.win32 : path.posix;
    assert.equal(system.platform, platform);
    assert.equal(system.arch, arch);
    assert.ok(system.release.length > 0 && system.image !== 'unreported');
    assert.equal(harness.platform, platform);
    assert.equal(harness.arch, arch);
    assert.equal(harness.node, 'v24.22.2');
    assert.equal(harness.versions.node, '24.22.2');
    assert.deepEqual(harness.execArgv, [
        ...(mode === 'forced' ? ['--expose-gc'] : []),
        '--import',
        'tsx',
    ]);
    assert.ok(paths.isAbsolute(harness.executablePath));
    const manifest = expected.artifacts;
    function match(name, measured) {
        const records = manifest.filter((item) => item.name === name);
        assert.equal(records.length, 1, 'Missing staged package ' + name);
        assert.deepEqual(measured, records[0]);
    }
    match(archiveFor(native ? kind : 'web'), host.archive);
    assert.equal(new Set(images.map((p) => p.pid)).size, images.length);
    for (const i of images) {
        assert.ok(paths.isAbsolute(i.path));
        if (i.role === 'controller-target' || i.role === 'gateway') {
            assert.equal(i.path, harness.executablePath);
            assert.equal(i.sha256, harness.executableSHA256);
        }
    }
    assert.equal(images.filter((p) => p.role === 'controller-target').length, 1);
    if (native) {
        const { runtime: r, holder, loaded } = host.desktop;
        const main = images.filter((i) => i.role === 'electron-main');
        assert.equal(main.length, 1);
        assert.equal(main[0].path, r.executable);
        assert.equal(main[0].bytes, loaded.executable.bytes);
        assert.equal(paths.basename(r.asar), 'app.asar');
        assert.equal(
            paths.basename(r.executable),
            platform === 'darwin'
                ? 'Diagnostic Hub'
                : platform === 'win32'
                  ? 'Diagnostic Hub.exe'
                  : 'diagnostic-hub',
        );
        assert.ok(paths.isAbsolute(r.profile));
        assert.ok(paths.isAbsolute(r.asar));
        assert.equal(images.filter((p) => p.role === 'renderer').length, 1);
        assert.ok(images.length >= 4);
        if (kind === 'linux-appimage') {
            assert.equal(path.posix.basename(r.appImage), host.archive.name);
            assert.equal(r.executable, r.appDir + '/diagnostic-hub');
            assert.match(path.posix.basename(r.appDir), /^appimage_extracted_[a-f0-9]{32}$/);
        }
        if (kind === 'linux-appimage' || kind === 'win32-x64') {
            const outer = images.find((p) => p.pid === holder);
            assert.ok(
                outer && holder !== r.pid,
                'The launcher must remain bound to the measured main process.',
            );
            assert.equal(outer.sha256, host.archive.sha256);
            assert.equal(outer.bytes, host.archive.bytes);
            if (kind === 'linux-appimage') assert.equal(outer.path, r.appImage);
        }
    } else {
        match(archiveFor('gateway'), host.gateway.archive);
        assert.equal(host.gateway.runtime.inspector, '--inspect=127.0.0.1:0');
        assert.match(host.gateway.runtime.entrySHA256, hash);
        const root = images.find((i) => i.pid === host.browser.root);
        assert.equal(root.path, host.browser.live.executable);
        assert.ok(images.some((p) => p.role === 'renderer'));
        assert.equal(images.filter((i) => i.role === 'gateway').length, 1);
        if (kind === 'webkit') {
            assert.ok(images.some((i) => i.role === 'browser-host'));
            assert.ok(images.some((i) => i.role === 'network'));
        }
        if (kind === 'firefox') assert.ok(images.some((p) => p.role === 'socket'));
        if (host.browser.engine === 'chromium') {
            assert.ok(images.some((p) => p.role === 'gpu'));
            assert.ok(images.some((p) => p.role === 'network.mojom.networkservice'));
        }
    }
    return context;
}

export async function readShippingPair(directory) {
    return {
        assessment: await readBoundedReceiptBytes(
            path.join(directory, 'assessment.json'),
            1024 ** 2,
        ),
        timeline: await readBoundedReceiptBytes(
            path.join(directory, 'timeline.jsonl'),
            maxTimeline,
        ),
        closure: await readBoundedReceiptBytes(path.join(directory, 'closure.json'), 1024 ** 2),
    };
}

function clockCheck(value, begin, end) {
    assert.ok(
        Number.isFinite(value) && value >= begin && value <= end,
        'Time falls outside the measured interval',
    );
}
function readJournal(bytes, job, finish) {
    assert.ok(bytes.length > 0 && bytes.length <= maxTimeline);
    let offset = 0,
        previous = job.deadlineMs - job.budgetMs;
    return {
        take(stage) {
            const end = bytes.indexOf(10, offset);
            assert.ok(
                end > offset && end - offset < 1024 ** 2,
                'Incomplete worker record: ' + stage,
            );
            const row = canonicalInput(bytes.subarray(offset, end + 1));
            offset = end + 1;
            assert.deepEqual(Object.keys(row), ['time', 'stage', 'data']);
            assert.equal(row.stage, stage);
            count(row.time, previous, finish);
            previous = row.time;
            return row.data;
        },
        time: () => previous,
        finish() {
            assert.equal(offset, bytes.length, 'Unaccounted worker records');
        },
    };
}
function observerClosure(bytes, job, expected, source) {
    const cl = canonicalInput(bytes.closure);
    assert.equal(cl.schemaVersion, 1);
    assert.equal(cl.kind, 'shipping-process-closure');
    assert.deepEqual(cl.job, job);
    assert.equal(cl.purpose, expected.purpose);
    assert.equal(cl.observer, expected.observer);
    assert.equal(cl.control, expected.control ?? null);
    const expectedCode = cl.control && cl.purpose === 'enforcement' ? 1 : 0;
    assert.deepEqual(cl.timeline, reviewSubject(bytes.timeline));
    assert.deepEqual(cl.source, source);
    assert.deepEqual(cl.stops, { shutdown: true, stdout: true, stderr: true });
    const { outcome } = cl;
    count(outcome.pid, 2);
    count(outcome.elapsedMs, 1, job.budgetMs);
    assert.deepEqual(outcome, {
        pid: outcome.pid,
        spawnObserved: true,
        exitObserved: true,
        closeObserved: true,
        code: expectedCode,
        signal: null,
        closeCode: expectedCode,
        closeSignal: null,
        error: null,
        timedOut: false,
        terminationRequested: false,
        killErrors: [],
        elapsedMs: outcome.elapsedMs,
    });
    count(cl.completedMs, job.deadlineMs - job.budgetMs + outcome.elapsedMs, job.deadlineMs - 1);
    return cl;
}
export function replayShipping(bytes, expected, source, policyBytes = null) {
    const { kind, mode, purpose, observer } = expected;
    const sampled = observer === '250ms',
        enforce = purpose === 'enforcement',
        pilot = purpose === 'preflight';
    assert.ok(['calibration', 'preflight', 'enforcement'].includes(purpose));
    const control = expected.control ?? null;
    assert.ok(
        control === null || ((enforce || pilot) && sampled && stockControls.includes(control)),
    );
    assert.ok(!enforce || sampled);
    assert.equal(enforce, Buffer.isBuffer(policyBytes));
    const { job } = canonicalInput(bytes.closure);
    assert.equal(job.schema, 1);
    assert.match(job.nonce, uuid);
    assert.equal(job.budgetMs, PRODUCT_SOAK_TIMING.budgetMs);
    assert.equal(job.reserveMs, PRODUCT_SOAK_TIMING.cleanupReserveMs);
    count(job.deadlineMs, job.budgetMs);
    const cl = observerClosure(bytes, job, expected, source);
    const journal = readJournal(bytes.timeline, job, cl.completedMs);
    const start = journal.take('shipping-start');
    assert.deepEqual(start.job, job);
    assert.equal(start.schemaVersion, 1);
    assert.equal(start.purpose, purpose);
    assert.equal(start.control, control);
    assert.equal(start.controller, cl.outcome.pid);
    const binding = start.binding;
    const context = validateBinding(binding, expected, source);
    {
        assert.ok(expected.hosted);
        assert.deepEqual(cl.hosted, expected.hosted);
        assert.deepEqual(binding.hosted, expected.hosted);
        const { hardware, system } = binding;
        assert.equal(system.environment, 'github-hosted');
        assert.match(system.revision, /^[a-zA-Z0-9._-]{4,100}$/);
        count(system.logicalProcessors, 1, 512);
        count(system.memoryGiB, 1, 1024);
        count(hardware.memory, 1024 ** 3);
        assert.equal(Math.round(hardware.memory / 1024 ** 3), system.memoryGiB);
        assert.ok(
            hardware.cpu.length > 0 &&
                hardware.cpu.every((v) => typeof v === 'string' && v.length > 0 && v.length <= 256),
        );
    }
    assert.ok(
        binding.images.some((p) => p.pid === start.controller && p.role === 'controller-target'),
    );
    const assessmentIdentity = digest(context);
    const assessment = journal.take('assessment-context');
    assert.ok(
        canonicalRecord(assessment).equals(bytes.assessment),
        'Independently retained assessment record differs from its original journal.',
    );
    assert.deepEqual(assessment, {
        context,
        assessmentIdentity,
        mode: enforce
            ? 'reviewed-policy-enforcement'
            : pilot
              ? 'nonqualifying-preflight'
              : 'unreviewed-product-calibration',
    });
    let assessor;
    const policySHA256 = enforce ? digest(policyBytes) : null;
    if (enforce) {
        const policy = canonicalInput(policyBytes);
        validateMemoryPolicy(policy, assessmentIdentity, context.scope.roles);
        assessor = new MemoryAssessment(policy);
    }
    const checks = [],
        cycles = [],
        coverage = new Set(),
        auxiliary = [],
        captures = new Set();
    let anchor,
        baseline,
        last = start.start;
    const expectedOrder = control
        ? controlWarmups.map((i) => 100 + i)
        : pilot
          ? [100, 101, 109, 107, 1, 3, 5, 7, 11, 13, 15, 17, 14, 18, 9, 23, 25, 102, 4]
          : [
                ...Array.from({ length: phaseCount.warmup }, (_, i) => i + 100),
                ...Array.from({ length: phaseCount.measured }, (_, i) => i),
            ];
    for (const index of expectedOrder) {
        const phase = index >= 100 ? 'warmup' : 'measured',
            ordinal = index % 100;
        const workRow = journal.take('shipping-cycle');
        const { begun, actionsEnd, ended, work, quiescence } = workRow;
        clockCheck(begun, last, start.start + job.budgetMs);
        clockCheck(actionsEnd, begun, ended);
        clockCheck(ended, actionsEnd, start.start + job.budgetMs - job.reserveMs);
        assert.ok(actionsEnd - begun >= work.delivery.elapsedMs);
        last = ended;
        anchor ??= work.accounting.captures.find((r) => r.id === work.rearm.id);
        const plan = replayOperations(binding, work, phase, ordinal, anchor, captures);
        if (plan.reopen) auxiliary.push(...work.reopened.exits);
        const row = journal.take('quiescent-checkpoint');
        assert.deepEqual(Object.keys(row), [
            'phase',
            'ordinal',
            'stateKey',
            'diskBytes',
            'cache',
            'processes',
        ]);
        assert.equal(row.phase, phase);
        assert.equal(row.ordinal, ordinal);
        assert.equal(row.stateKey, plan.stateKey);
        assert.deepEqual(row.cache, {
            precision: quiescence.disk.precision,
            anchor: anchor.id,
            committedBytes: plan.diskBytes,
        });
        validateSampleSeries(binding.images, row.processes, kind);
        const facts = checkQuiescence(quiescence, row, binding, baseline);
        baseline ??= facts;
        checks.push(row);
        const cycle = journal.take(phase + '-cycle');
        assert.deepEqual(cycle, {
            ordinal,
            diskRecords: plan.diskRecords,
            diskBytes: row.diskBytes,
            cache: row.cache,
            coverage: work.coverage,
            capturedBytes: work.accounting.committedBytes,
            exportedBytes: work.exportedBytes,
        });
        assert.ok(journal.time() < job.deadlineMs - job.reserveMs);
        if (phase === 'warmup') assessor?.warm(row.processes, row.stateKey);
        else assessor?.observe(row.processes, row.stateKey);
        if (phase === 'measured' || pilot) for (const name of work.coverage) coverage.add(name);
        cycles.push({
            plan,
            begun,
            actionsEnd,
            ended,
            diskBytes: row.diskBytes,
            owned: quiescence.owners.resources,
            cache: quiescence.service.gateway?.target.cache ?? quiescence.service.target.cache,
        });
    }
    let detected;
    if (control) {
        const detail = journal.take('retention-control');
        const restoredEvidence = (checkpoint) => {
            const { processes, ...quiescence } = checkpoint;
            validateSampleSeries(
                binding.images.filter((i) => i.role !== 'controller-target'),
                processes,
                kind,
            );
            checkQuiescence(
                quiescence,
                { processes, diskBytes: quiescence.disk.usageBytes },
                binding,
                baseline,
            );
            return processes;
        };
        for (const point of detail.observation.points ?? []) {
            const rows = restoredEvidence(point.checkpoint);
            assert.deepEqual(
                point.sample,
                rows.find((v) => v.pid === detail.observation.pid),
            );
        }
        restoredEvidence(detail.restored);
        detected = verifySensitivity(
            binding,
            control,
            checks,
            policyBytes ? canonicalInput(policyBytes) : null,
            assessmentIdentity,
            detail.observation,
        );
        assert.deepEqual(detail.result, detected);
    } else assert.deepEqual([...coverage].sort(), shippingCases(kind));
    let window, measured;
    if (!pilot && !control) {
        window = journal.take('measurement-window');
        measured = validateSoakMeasurementWindow(window);
        assert.equal(window.warmupStartMs, start.start);
        assert.equal(measured.completedCycles, phaseCount.measured);
        for (const phase of ['warmup', 'measured']) {
            const group = cycles.filter((row) => row.plan.phase === phase);
            const weights = group.map(({ plan }) => shippingWeight(kind, plan));
            const total = weights.reduce((a, b) => a + b);
            let position = 0;
            const duration = PRODUCT_SOAK_TIMING[phase + 'Ms'] + 250;
            for (const row of group) {
                const t = window[phase + 'StartMs'];
                position += weights[row.plan.ordinal];
                clockCheck(row.begun, t, window[phase + 'EndMs']);
                clockCheck(
                    row.ended,
                    t + (duration * position) / total - 3,
                    window[phase + 'EndMs'],
                );
            }
        }
    }
    const shutdown = journal.take('shutdown');
    checkShutdown(shutdown, binding, cl.retired, auxiliary);
    assert.ok(shutdown.observedMs <= journal.time());
    const receipt = journal.take('receipt');
    journal.finish();
    const { totalMs } = receipt;
    count(totalMs, 1, job.budgetMs - 1);
    const finished = job.deadlineMs - job.budgetMs + totalMs;
    clockCheck(finished, shutdown.observedMs, journal.time());
    assert.ok(totalMs >= last - start.start);
    if (window) assert.ok(totalMs >= window.measuredEndMs - window.warmupStartMs);
    if (control) {
        assert.deepEqual(receipt, {
            status: enforce ? 'expected-negative-detected' : 'nonqualifying-control',
            control,
            assessmentIdentity,
            policySHA256,
            failure: null,
            totalMs,
        });
        return { context, assessment, binding, receipt, cycles, checks, cl, control: detected };
    }
    const statistics = pilot ? null : calibrationStatistics(checks);
    const memory = enforce
        ? {
              status: 'passed-reviewed-metrics',
              assessmentIdentity,
              policySHA256,
              metrics: assessor.finish(),
              unqualifiedMetrics: assessor.unqualifiedMetrics(),
          }
        : pilot
          ? { status: 'preflight' }
          : { status: 'unreviewed-product-calibration', statistics };
    assert.deepEqual(receipt, {
        status: enforce
            ? 'passed-reviewed-memory-scope'
            : pilot
              ? 'nonqualifying-preflight'
              : 'collected-product-calibration-evidence',
        lane: shippingLane(kind),
        gcMode: mode,
        sourceSHA256: source.sourceSHA256,
        adapterHash: source.adapterHash,
        assessmentIdentity,
        policySHA256,
        ...(pilot
            ? {}
            : {
                  achievedWarmupMs: measured.achievedWarmupMs,
                  achievedMeasuredMs: measured.achievedMeasuredMs,
                  measurementWindow: window,
              }),
        cycles: cycles.filter((x) => x.plan.phase === 'measured').length,
        warmupCycles: cycles.filter((x) => x.plan.phase === 'warmup').length,
        coverage: [...coverage].sort(),
        missing: [],
        memory,
        failure: null,
        totalMs,
    });
    const gc = enforce
        ? {
              status: 'passed',
              gcMode: mode,
              policySHA256,
              assessmentIdentity,
              sourceSHA256: source.sourceSHA256,
              adapterHash: source.adapterHash,
              ...measured,
              totalMs,
              receiptSHA256: cl.timeline.sha256,
          }
        : null;
    return { context, assessment, binding, gc, receipt, statistics, cycles, checks, cl };
}
