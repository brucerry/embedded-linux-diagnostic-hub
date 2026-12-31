import { requiredCoverage, applicableMetrics } from './shipping-census.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { PRODUCT_SOAK_TIMING } from './product-soak-contract.mjs';
import { memoryMetrics, median, validateProcessSample } from './memory-assessment.mjs';
import {
    shippingProfile,
    shippingScope,
    shippingCases,
    shippingLane,
    phaseCount,
    primaryBytes,
    largeBytes,
} from './shipping-workload.mjs';
export const digest = (value) =>
    createHash('sha256')
        .update(Buffer.isBuffer(value) ? value : JSON.stringify(value))
        .digest('hex');
const idPattern = /^[a-f0-9]{64}$/;
export const keyOf = ({ pid, created, role }) => JSON.stringify([pid, created, role]);
const normalized = (file) => file.replaceAll('\\', '/');
function validImage(row) {
    assert.ok(Number.isSafeInteger(row.bytes) && row.bytes > 0);
    assert.match(row.sha256, idPattern);
}
export function checkLoader(loader) {
    assert.equal(loader.optionalNativeAddon, 'absent');
    assert.equal(loader.bindingAvailable, false);
    assert.ok(
        Array.isArray(loader.loaded) && loader.loaded.length >= 3 && loader.loaded.length <= 512,
    );
    const seen = new Set();
    for (const file of loader.loaded) {
        assert.match(
            file.name,
            /^node_modules\/ssh2\/(?:package\.json|lib\/(?:[a-zA-Z0-9_-]+\/)*[A-Za-z0-9_.-]+\.js)$/,
        );
        validImage(file);
        assert.ok(!seen.has(file.name));
        seen.add(file.name);
    }
    for (const name of ['index.js', 'protocol/crypto.js', 'protocol/crypto/poly1305.js'])
        assert.ok(seen.has('node_modules/ssh2/lib/' + name));
}

export function assessmentContext(binding) {
    const { source, kind, mode, observer, harness, host, images, system, runId, runAttempt } =
        binding;
    const { desktop, browser, gateway, archive } = host;
    const lane = shippingLane(kind);
    validImage(archive);
    assert.match(source.commit, /^[a-f0-9]{40}$/);
    assert.match(source.tree, /^[a-f0-9]{40}$/);
    for (const hash of [
        source.sourceSHA256,
        source.inventorySHA256,
        source.adapterHash,
        host.observerSHA256,
        harness.executableSHA256,
    ])
        assert.match(hash, idPattern);
    assert.ok(['normal', 'forced'].includes(mode));
    assert.ok(['250ms', 'disabled'].includes(observer));
    assert.ok(Array.isArray(images) && images.length >= 3 && images.length <= 256);
    const roles = [...new Set(images.map((i) => i.role))].sort();
    const native = lane === 'desktop';
    assert.equal(Boolean(desktop), native);
    assert.equal(Boolean(browser), !native);
    assert.equal(Boolean(gateway), !native);
    assert.ok(roles.includes('controller-target') && roles.includes('renderer'));
    const command = native ? desktop.runtime.flags : browser.live.launch;
    assert.ok(
        Array.isArray(command) &&
            command.every(
                (v) =>
                    typeof v === 'string' &&
                    !/^--(?:no-sandbox|disable-web-security|js-flags)/i.test(v),
            ),
    );
    if (native) {
        checkLoader(desktop.loader);
        validImage(desktop.loaded.asar);
        validImage(desktop.loaded.executable);
        assert.deepEqual(desktop.archive, archive);
        const r = desktop.runtime;
        assert.equal(r.platform, harness.platform);
        assert.equal(r.arch, harness.arch);
        assert.equal(r.version, '0.6.0');
        assert.equal(r.electron, '44.5.1');
        assert.ok(r.packaged && r.sandbox && r.contextIsolation && !r.nodeIntegration);
        const actual = images.find((i) => i.pid === r.pid && i.role === 'electron-main');
        assert.ok(actual);
        assert.equal(actual.sha256, desktop.loaded.executable.sha256);
        assert.ok(images.some((i) => i.pid === r.renderer && i.role === 'renderer'));
    } else {
        validImage(gateway.archive);
        checkLoader(gateway.loader);
        assert.equal(browser.engine, kind === 'gateway' ? 'chromium' : kind);
        assert.match(browser.version, /^[0-9]+\./);
        validImage(browser.distribution);
        validImage(browser.live.image);
        assert.ok(
            images.some(
                (i) =>
                    i.role === 'browser' &&
                    i.pid === browser.root &&
                    i.sha256 === browser.live.image.sha256,
            ),
        );
        assert.ok(
            images.some(
                (i) =>
                    i.role === 'gateway' &&
                    i.pid === gateway.process.pid &&
                    i.created === gateway.process.startTicks &&
                    i.sha256 === harness.executableSHA256,
            ),
        );
        assert.equal(gateway.runtime.gcMode, mode);
        assert.equal(gateway.runtime.nodeVersion, harness.node);
        assert.equal(gateway.runtime.executable, harness.executablePath);
    }
    assert.equal(harness.nodeOptions, null);
    assert.equal(harness.execArgv.includes('--expose-gc'), mode === 'forced');
    assert.ok(
        images.some((i) => i.role === 'controller-target' && i.sha256 === harness.executableSHA256),
    );
    const runtimeIdentity = {};
    const typedImages = images.map((row) => {
        validImage(row);
        assert.ok(path.win32.isAbsolute(row.path) || path.posix.isAbsolute(row.path));
        const suffix = path.posix.basename(normalized(row.path));
        assert.ok(suffix.length > 0 && suffix.length <= 256);
        const family =
            row.role === 'controller-target' || row.role === 'gateway'
                ? 'node'
                : native
                  ? 'desktop'
                  : 'browser';
        // Keep original paths, file hashes, roots and PID/creation tuples in the observation.
        // The portable extraction directory, mount path and browser profile differ across hosts.
        const image = {
            executablePath: family + '/' + row.sha256 + '/' + suffix,
            executableSHA256: row.sha256,
            bytes: row.bytes,
            launch: {
                role: row.role,
                mode,
                flags:
                    family === 'node'
                        ? row.role === 'gateway'
                            ? [gateway.runtime.inspector, 'dist-gateway/main.cjs']
                            : harness.execArgv
                        : command,
            },
        };
        if (runtimeIdentity[row.role]) assert.deepEqual(runtimeIdentity[row.role], image);
        runtimeIdentity[row.role] = image;
        return row.role;
    });
    const sorted = Object.fromEntries(roles.map((role) => [role, runtimeIdentity[role]]));
    const surface = native
        ? {
              electron: desktop.runtime.electron,
              chromium: desktop.runtime.chromium,
              node: desktop.runtime.node,
              loaded: desktop.loaded,
              loaderSHA256: digest(desktop.loader),
              sandbox: desktop.runtime.sandbox,
          }
        : {
              engine: browser.engine,
              version: browser.version,
              distribution: browser.distribution,
              live: browser.live.image,
              gateway: gateway.archive,
              entrySHA256: gateway.runtime.entrySHA256,
              loaderSHA256: digest(gateway.loader),
          };
    const { executablePath, ...node } = harness;
    return {
        sourceSHA256: source.sourceSHA256,
        adapterHash: source.adapterHash,
        source,
        kind,
        runId,
        runAttempt,
        scope: {
            roles,
            runtimeIdentity: sorted,
            unsupported: {},
            processRoles: typedImages.sort(),
            metricCoverage: requiredCoverage(kind, images),
            shortLived:
                'PID and creation identity, sampled RSS peak where observable, closure and final census. No retained-state slope is attributed to retired processes.',
        },
        harness: node,
        system,
        asset: archive,
        surface,
        observerSHA256: host.observerSHA256,
        config: {
            lane,
            gcMode: mode,
            observer,
            viewer: true,
            component: false,
            profile: shippingProfile,
            qualificationScope: shippingScope(kind),
            ...PRODUCT_SOAK_TIMING,
            phaseCount,
            primaryBytes,
            largeBytes,
            requirements: shippingCases(kind),
            checkpointGrouping: 'catalog-mode/disk-records/process-instance/v1',
            shutdownObserver: 'owned-pid-creation-exit-close/v1',
        },
    };
}

export function validateSampleSeries(images, processes, kind) {
    assert.deepEqual(
        processes.map(keyOf).sort(),
        images.map(keyOf).sort(),
        'A retained process changed after warm-up started.',
    );
    assert.equal(new Set(processes.map((p) => p.pid)).size, processes.length);
    for (const p of processes) {
        validateProcessSample(p);
        assert.equal(p.state, 'running');
        assert.ok(p.rssBytes > 0);
        const required = applicableMetrics(p.role, kind);
        assert.deepEqual(
            memoryMetrics.filter((name) => p[name] !== null),
            required,
            'Retained metric support changed for ' + p.role,
        );
        if (required.length < memoryMetrics.length)
            assert.ok(
                p.unsupported.length &&
                    p.unsupported.every(
                        (reason) => typeof reason === 'string' && reason.trim().length > 0,
                    ),
            );
    }
}

// Raw calibration statistics only. There is no fallback budget and this calculation
// never marks a policy reviewed. The independent policy replay uses MemoryAssessment.
export function calibrationStatistics(checkpoints) {
    const groups = new Map();
    const counts = { 'constant/1': [6, 50], 'growing/2': [3, 25], 'growing/3': [3, 25] };
    const support = new Map();
    const expected = checkpoints[0].processes.map(keyOf).sort();
    assert.equal(checkpoints.length, phaseCount.warmup + phaseCount.measured);
    for (const row of checkpoints) {
        assert.deepEqual(row.processes.map(keyOf).sort(), expected);
        for (const p of row.processes) {
            const available = memoryMetrics.filter((m) => p[m] !== null);
            if (!support.has(p.role)) support.set(p.role, available);
            assert.deepEqual(available, support.get(p.role), 'Incomplete metric series');
        }
        for (const p of row.processes)
            for (const metric of memoryMetrics) {
                if (p[metric] === null) continue;
                const key = JSON.stringify([row.stateKey, p.pid, p.created, p.role, metric]);
                let g = groups.get(key);
                if (!g)
                    groups.set(key, (g = { key, role: p.role, metric, warmup: [], measured: [] }));
                g[row.phase].push(p[metric]);
            }
    }
    assert.ok(groups.size > 0 && groups.size <= 1024);
    return [...groups.values()].map(({ key, role, metric, warmup, measured }) => {
        assert.deepEqual(
            [warmup.length, measured.length],
            counts[JSON.parse(key)[0]],
            'Incomplete matched-state checkpoint counts',
        );
        const baseline = median(warmup.slice(-3)),
            n = measured.length,
            mean = (n - 1) / 2;
        const slope =
            measured.reduce((s, v, i) => s + (i - mean) * v, 0) /
            measured.reduce((s, _, i) => s + (i - mean) ** 2, 0);
        assert.ok(Number.isFinite(slope));
        return {
            key,
            role,
            metric,
            baseline,
            count: n,
            maxDelta: Math.max(...measured) - baseline,
            bytesPerCycle: slope,
            firstMedian: median(measured.slice(0, 3)),
            lastMedian: median(measured.slice(-3)),
        };
    });
}
