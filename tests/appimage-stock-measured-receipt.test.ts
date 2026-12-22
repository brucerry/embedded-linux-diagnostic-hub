import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
    consumeStockMeasuredDiagnostic,
    stockCaptureChunk,
    stockScheduleDelay,
    STOCK_ROUNDS,
} from './fixtures/appimage-stock-measured-receipt.mjs';

const hex = (c: string, n = 64) => c.repeat(n);
const ids = (i: number) => 'a0000000-0000-4000-8000-' + String(i).padStart(12, '0');
function fixture() {
    const source = {
        version: '0.6.0',
        commit: hex('a', 40),
        tree: hex('b', 40),
        runId: '120',
        runAttempt: '1',
    };
    const pkg = { name: 'Diagnostic-Hub-linux-x64.AppImage', bytes: 100, sha256: hex('c') };
    const runtime = {
        platform: 'linux',
        arch: 'x64',
        electron: '44.5.1',
        node: '24.22.0',
        chrome: '1.2.3.4',
        executableSHA256: hex('d'),
        asarSHA256: hex('e'),
        sandbox: true,
        packageApp: true,
    };
    const binding = { source, package: pkg, runtime, profileToken: hex('c', 32) };
    const processRow = (pid: number) => ({
        pid,
        ppid: 1,
        startTicks: String(100 + pid),
        rssBytes: 4096,
    });
    const sample = (stage: string, elapsedMs: number) => ({
        stage,
        elapsedMs,
        main: processRow(2),
        renderer: processRow(3),
    });
    const rounds = Array.from({ length: STOCK_ROUNDS }, (_, i) => ({
        ordinal: i,
        input: {
            captureId: ids(i),
            rawBytes: 33 * 1024 ** 2,
            rawSHA256: String(i).padStart(64, '0'),
        },
        cancel: {
            modalConfirmed: true,
            stockCancelJoined: true,
            destinationUnchanged: true,
            temporaryAbsent: true,
        },
        saved: { bytes: 46 * 1024 ** 2, sha256: String(i + 500).padStart(64, '0') },
        samples: ['ready', 'capture-joined', 'cancel-joined', 'save-joined', 'retired'].map(
            (stage, index) => sample(stage, 2 + i * 18250 + index),
        ),
        outputRetired: true,
        liveCaptureRetired: true,
    }));
    const receipt = {
        schemaVersion: 1,
        kind: 'appimage-stock-linux-pid1-measured',
        status: 'diagnostic-only',
        releaseAcceptance: false,
        measuredCoverage: false,
        mode: 'unforced',
        ...binding,
        loader: {
            ssh2Entry: 'node_modules/ssh2/lib/index.js',
            optionalSshCacheAbsent: true,
            asarSHA256: runtime.asarSHA256,
            packedSshPinsVerified: true,
        },
        catalog: { samePhysicalSQLite: true, retiredOnNormalClose: true, identitySHA256: hex('e') },
        rounds,
        termination: { scope: 'direct-child-only', code: 0, signal: null as null | string },
        policy: {
            warmup: 1,
            measured: 100,
            minMeasuredMs: 1800000,
            fixedSpacingMs: 18250,
            perProcessRSSOnly: true,
            outputDigestBeforeRetirement: true,
        },
        startup: sample('startup', 0),
    };
    const expected = structuredClone({
        ...binding,
        captureRecords: rounds.map((v) => ({ input: v.input, saved: v.saved })),
    });
    return { receipt, expected };
}
const bytes = (v: unknown) => Buffer.from(JSON.stringify(v) + '\n');

test('stock AppImage measured consistency remains a diagnostic, not qualification', () => {
    const { receipt, expected } = fixture();
    const raw = bytes(receipt);
    assert.deepEqual(consumeStockMeasuredDiagnostic(raw, expected), {
        status: 'diagnostic-only',
        releaseAcceptance: false,
        measuredCoverage: false,
        observedMeasuredMs: 1806753,
        measuredRounds: 100,
        sha256: createHash('sha256').update(raw).digest('hex'),
    });
});

test('stock AppImage measured consistency refuses missing, substituted, and relabelled evidence', () => {
    type Receipt = ReturnType<typeof fixture>['receipt'];
    const probes: ((v: Receipt) => void)[] = [
        (v) => {
            v.rounds.pop();
        },
        (v) => {
            v.rounds[2].samples[4].renderer.pid = 9;
        },
        (v) => {
            v.rounds[100].samples[0].elapsedMs -= 5;
        },
        (v) => {
            v.rounds[2].input.rawSHA256 = v.rounds[1].input.rawSHA256;
        },
        (v) => {
            v.rounds[24].liveCaptureRetired = false;
        },
        (v) => {
            v.releaseAcceptance = true;
        },
        (v) => {
            v.rounds[6].samples[1].stage = 'skipped';
        },
        (v) => {
            v.rounds[3].saved.sha256 = hex('d');
        },
        (v) => {
            v.termination.signal = 'SIGTERM';
        },
        (v) => {
            v.kind = 'appimage-stock-measured-diagnostic';
        },
        (v) => {
            v.source.commit = hex('f', 40);
        },
        (v) => {
            v.mode = 'forced';
        },
    ];
    for (const edit of probes) {
        const { receipt, expected } = fixture();
        edit(receipt);
        assert.throws(() => consumeStockMeasuredDiagnostic(bytes(receipt), expected));
    }
});

test('stock AppImage synthetic chunk and start slots remain bounded and disjoint', () => {
    const markers = new Set();
    for (let i = 0; i < STOCK_ROUNDS; i++) {
        const c = stockCaptureChunk(i);
        assert.equal(c.length, 128 * 1024);
        markers.add(c.subarray(0, 10).toString('ascii'));
    }
    assert.equal(markers.size, 101);
    assert.equal(stockScheduleDelay(0, 100, 0), 1806750);
    assert.equal(stockScheduleDelay(100, 2, 999999), 0);
    assert.throws(() => stockCaptureChunk(101));
    assert.throws(() => stockScheduleDelay(0, 1, 0));
});
