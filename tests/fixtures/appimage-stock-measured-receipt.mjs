import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
    APPIMAGE_STOCK_REPEAT_BYTES,
    consumeAppImageMemoryObservation,
} from './appimage-native-memory-observation.mjs';

export const STOCK_WARMUP = 1;
export const STOCK_MEASURED = 100;
export const STOCK_ROUNDS = STOCK_WARMUP + STOCK_MEASURED;
export const STOCK_SPACING_MS = 18250;
export const STOCK_MINIMUM_MS = 1800000;
export const STOCK_MAXIMUM_MS = 3600000;
const sha = /^[a-f0-9]{64}$/;
const keys = (a, b) => assert.deepEqual(Object.keys(a).sort(), b.slice().sort());
export const stockLabel = (i) => 'Packaged native repeat ' + String(i).padStart(3, '0');

export function stockCaptureChunk(i) {
    assert.ok(Number.isSafeInteger(i) && i >= 0 && i < STOCK_ROUNDS);
    const chunk = Buffer.alloc(128 * 1024, 65 + (i % 26));
    chunk.write('STOCK-' + String(i).padStart(3, '0') + '\n', 0, 'ascii');
    return chunk;
}

export function stockScheduleDelay(firstMeasuredReady, index, now) {
    assert.ok(Number.isFinite(now) && Number.isFinite(firstMeasuredReady));
    assert.ok(Number.isSafeInteger(index) && index > STOCK_WARMUP && index < STOCK_ROUNDS);
    const target = firstMeasuredReady + (index - STOCK_WARMUP) * STOCK_SPACING_MS;
    return Math.max(0, Math.ceil(target - now));
}

export function consumeStockMeasuredDiagnostic(bytes, expected) {
    assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= 256 * 1024);
    const x = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    assert.ok(Buffer.from(JSON.stringify(x) + '\n').equals(bytes));
    keys(x, [
        'schemaVersion',
        'kind',
        'status',
        'releaseAcceptance',
        'measuredCoverage',
        'mode',
        'source',
        'package',
        'runtime',
        'profileToken',
        'catalog',
        'loader',
        'rounds',
        'termination',
        'policy',
        'startup',
    ]);
    assert.deepEqual(
        [x.schemaVersion, x.kind, x.status, x.releaseAcceptance, x.measuredCoverage, x.mode],
        [1, 'appimage-stock-linux-pid1-measured', 'diagnostic-only', false, false, 'unforced'],
    );
    assert.deepEqual(x.policy, {
        warmup: STOCK_WARMUP,
        measured: STOCK_MEASURED,
        minMeasuredMs: STOCK_MINIMUM_MS,
        fixedSpacingMs: STOCK_SPACING_MS,
        perProcessRSSOnly: true,
        outputDigestBeforeRetirement: true,
    });
    keys(x.catalog, ['samePhysicalSQLite', 'retiredOnNormalClose', 'identitySHA256']);
    assert.deepEqual([x.catalog.samePhysicalSQLite, x.catalog.retiredOnNormalClose], [true, true]);
    assert.match(x.catalog.identitySHA256, sha);
    assert.deepEqual(x.loader, {
        ssh2Entry: 'node_modules/ssh2/lib/index.js',
        optionalSshCacheAbsent: true,
        asarSHA256: expected.runtime.asarSHA256,
        packedSshPinsVerified: true,
    });
    assert.ok(Array.isArray(x.rounds) && Array.isArray(expected.captureRecords));
    assert.equal(x.rounds.length, STOCK_ROUNDS);
    assert.equal(expected.captureRecords.length, STOCK_ROUNDS);
    const ids = new Set(),
        raw = new Set(),
        saved = new Set();
    let previous = -1,
        firstMeasured = -1,
        identities;
    const checkSample = (sample) => {
        assert.ok(
            Number.isSafeInteger(sample.elapsedMs) &&
                sample.elapsedMs > previous &&
                sample.elapsedMs <= STOCK_MAXIMUM_MS,
        );
        previous = sample.elapsedMs;
        const current = [sample.main, sample.renderer].map((v) => [v.pid, v.ppid, v.startTicks]);
        if (identities) assert.deepEqual(current, identities);
        else identities = current;
        for (const proc of [sample.main, sample.renderer]) {
            keys(proc, ['pid', 'ppid', 'startTicks', 'rssBytes']);
            assert.ok(
                Number.isSafeInteger(proc.pid) &&
                    proc.pid > 0 &&
                    Number.isSafeInteger(proc.ppid) &&
                    proc.ppid > 0 &&
                    /^[1-9][0-9]*$/.test(proc.startTicks) &&
                    Number.isSafeInteger(proc.rssBytes) &&
                    proc.rssBytes > 0 &&
                    proc.rssBytes % 1024 === 0,
            );
        }
        assert.notEqual(sample.main.pid, sample.renderer.pid);
    };
    keys(x.startup, ['stage', 'elapsedMs', 'main', 'renderer']);
    assert.equal(x.startup.stage, 'startup');
    assert.ok(x.startup.elapsedMs >= 0);
    checkSample(x.startup);
    for (const [i, row] of x.rounds.entries()) {
        keys(row, [
            'ordinal',
            'input',
            'cancel',
            'saved',
            'samples',
            'outputRetired',
            'liveCaptureRetired',
        ]);
        assert.equal(row.ordinal, i);
        assert.equal(row.outputRetired, true);
        assert.equal(row.liveCaptureRetired, true);
        keys(row.input, ['captureId', 'rawBytes', 'rawSHA256']);
        assert.match(row.input.captureId, /^[a-f0-9-]{36}$/);
        assert.equal(row.input.rawBytes, APPIMAGE_STOCK_REPEAT_BYTES);
        assert.match(row.input.rawSHA256, sha);
        assert.ok(!ids.has(row.input.captureId) && !raw.has(row.input.rawSHA256));
        ids.add(row.input.captureId);
        raw.add(row.input.rawSHA256);
        assert.deepEqual(row.input, expected.captureRecords[i].input);
        assert.deepEqual(row.cancel, {
            modalConfirmed: true,
            stockCancelJoined: true,
            destinationUnchanged: true,
            temporaryAbsent: true,
        });
        keys(row.saved, ['bytes', 'sha256']);
        assert.deepEqual(row.saved, expected.captureRecords[i].saved);
        assert.match(row.saved.sha256, sha);
        assert.ok(
            Number.isSafeInteger(row.saved.bytes) &&
                row.saved.bytes > APPIMAGE_STOCK_REPEAT_BYTES &&
                row.saved.bytes <= 128 * 1024 ** 2 &&
                !saved.has(row.saved.sha256),
        );
        saved.add(row.saved.sha256);
        assert.ok(Array.isArray(row.samples) && row.samples.length === 5);
        assert.deepEqual(
            row.samples.map((s) => s.stage),
            ['ready', 'capture-joined', 'cancel-joined', 'save-joined', 'retired'],
        );
        const cycle = row.samples[0].elapsedMs;
        if (i === STOCK_WARMUP) firstMeasured = cycle;
        if (i >= STOCK_WARMUP)
            assert.ok(cycle >= firstMeasured + (i - STOCK_WARMUP) * STOCK_SPACING_MS - 1);
        for (const sample of row.samples) {
            keys(sample, ['stage', 'elapsedMs', 'main', 'renderer']);
            checkSample(sample);
        }
        // Preserve the unmodified raw elapsed times in the outer report; only the
        // existing per-operation parser sees a projection with relative times.
        consumeAppImageMemoryObservation(
            Buffer.from(
                JSON.stringify({
                    schemaVersion: 1,
                    kind: 'appimage-native-process-memory-observation',
                    status: 'diagnostic-only',
                    releaseAcceptance: false,
                    measuredCoverage: false,
                    source: x.source,
                    package: x.package,
                    runtime: x.runtime,
                    profileToken: x.profileToken,
                    samples: row.samples
                        .filter((s) => ['ready', 'cancel-joined', 'save-joined'].includes(s.stage))
                        .map((s) => ({ ...s, elapsedMs: s.elapsedMs - cycle })),
                    termination: x.termination,
                }) + '\n',
            ),
            expected,
        );
    }
    const measured = x.rounds.at(-1).samples[3].elapsedMs - firstMeasured;
    assert.ok(measured >= STOCK_MINIMUM_MS);
    return Object.freeze({
        status: 'diagnostic-only',
        releaseAcceptance: false,
        measuredCoverage: false,
        observedMeasuredMs: measured,
        measuredRounds: STOCK_MEASURED,
        sha256: createHash('sha256').update(bytes).digest('hex'),
    });
}
