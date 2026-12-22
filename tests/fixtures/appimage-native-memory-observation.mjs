import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export const appImageMemoryStages = Object.freeze(['ready', 'cancel-joined', 'save-joined']);
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const hex40 = /^[a-f0-9]{40}$/;
const hex64 = /^[a-f0-9]{64}$/;
const run = /^[1-9][0-9]{0,31}$/;
const version = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const decimal = /^[1-9][0-9]{0,19}$/;
const exact = (value, names) => {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value));
    assert.deepEqual(Object.keys(value).sort(), [...names].sort());
};

/** Interpret actual kernel readings. Caller reads stat/status/stat for this owned PID, with bounds. */
export function observeAppImageProcess(expectedPid, before, status, after) {
    assert.ok(positive(expectedPid));
    function stat(text) {
        assert.ok(
            typeof text === 'string' &&
                Buffer.byteLength(text) <= 8192 &&
                text.startsWith(expectedPid + ' ('),
        );
        const last = text.lastIndexOf(') ');
        assert.ok(last > 0);
        const fields = text
            .slice(last + 2)
            .trim()
            .split(/\s+/);
        assert.ok(
            fields.length >= 20 &&
                /^[RSDITt]$/.test(fields[0]) &&
                /^(0|[1-9][0-9]{0,19})$/.test(fields[1]) &&
                decimal.test(fields[19]),
        );
        const ppid = Number(fields[1]);
        assert.ok(Number.isSafeInteger(ppid));
        return { pid: expectedPid, ppid, startTicks: fields[19] };
    }
    const first = stat(before);
    assert.deepEqual(stat(after), first, 'Process identity changed during sample.');
    assert.ok(typeof status === 'string' && Buffer.byteLength(status) <= 32768);
    const lines = (pattern) => [...status.matchAll(pattern)];
    const pid = lines(/^Pid:\s+([1-9][0-9]*)\s*$/gm);
    const ppid = lines(/^PPid:\s+([0-9]+)\s*$/gm);
    const rss = lines(/^VmRSS:[ \t]+([1-9][0-9]*)[ \t]+kB[ \t]*$/gm);
    assert.equal(pid.length, 1);
    assert.equal(ppid.length, 1);
    assert.equal(rss.length, 1);
    assert.equal(Number(pid[0][1]), first.pid);
    assert.equal(Number(ppid[0][1]), first.ppid);
    const rssBytes = Number(rss[0][1]) * 1024;
    assert.ok(positive(rssBytes));
    return { ...first, rssBytes };
}

/**
 * Consistency parser, not provenance authentication, scope closure, policy, or verdict.
 * expected is independently selected exact build/run identity, not inferred from this receipt.
 */
export function consumeAppImageMemoryObservation(bytes, expected) {
    assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= 8192);
    const record = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    assert.ok(Buffer.from(JSON.stringify(record) + '\n').equals(bytes), 'Noncanonical evidence.');
    exact(record, [
        'schemaVersion',
        'kind',
        'status',
        'releaseAcceptance',
        'measuredCoverage',
        'source',
        'package',
        'runtime',
        'profileToken',
        'samples',
        'termination',
    ]);
    assert.deepEqual(
        [
            record.schemaVersion,
            record.kind,
            record.status,
            record.releaseAcceptance,
            record.measuredCoverage,
        ],
        [1, 'appimage-native-process-memory-observation', 'diagnostic-only', false, false],
    );
    const { source, runtime, samples, termination } = record;
    exact(source, ['version', 'commit', 'tree', 'runId', 'runAttempt']);
    assert.deepEqual(source, expected.source);
    assert.ok(
        version.test(source.version) &&
            hex40.test(source.commit) &&
            hex40.test(source.tree) &&
            run.test(source.runId) &&
            source.runAttempt === '1',
    );
    exact(record.package, ['name', 'bytes', 'sha256']);
    assert.deepEqual(record.package, expected.package);
    assert.equal(record.package.name, 'Diagnostic-Hub-linux-x64.AppImage');
    assert.ok(positive(record.package.bytes) && hex64.test(record.package.sha256));
    exact(runtime, [
        'platform',
        'arch',
        'electron',
        'node',
        'chrome',
        'executableSHA256',
        'asarSHA256',
        'sandbox',
        'packageApp',
    ]);
    assert.deepEqual(runtime, expected.runtime);
    assert.deepEqual(
        [runtime.platform, runtime.arch, runtime.electron, runtime.sandbox, runtime.packageApp],
        ['linux', 'x64', '44.5.1', true, true],
    );
    assert.ok(
        /^24\.\d+\.\d+$/.test(runtime.node) &&
            /^\d+\.\d+\.\d+\.\d+$/.test(runtime.chrome) &&
            hex64.test(runtime.executableSHA256) &&
            hex64.test(runtime.asarSHA256),
    );
    assert.equal(record.profileToken, expected.profileToken);
    assert.match(record.profileToken, /^[a-f0-9]{32}$/);
    assert.ok(Array.isArray(samples));
    assert.deepEqual(
        samples.map((s) => s.stage),
        appImageMemoryStages,
    );
    for (const [index, sample] of samples.entries()) {
        exact(sample, ['stage', 'elapsedMs', 'main', 'renderer']);
        assert.ok(
            Number.isSafeInteger(sample.elapsedMs) &&
                sample.elapsedMs >= 0 &&
                sample.elapsedMs <= 120000 &&
                (!index || sample.elapsedMs > samples[index - 1].elapsedMs),
        );
        for (const role of ['main', 'renderer']) {
            const row = sample[role];
            exact(row, ['pid', 'ppid', 'startTicks', 'rssBytes']);
            assert.ok(
                positive(row.pid) &&
                    Number.isSafeInteger(row.ppid) &&
                    row.ppid > 0 &&
                    typeof row.startTicks === 'string' &&
                    decimal.test(row.startTicks) &&
                    positive(row.rssBytes) &&
                    row.rssBytes % 1024 === 0,
            );
            if (index)
                for (const field of ['pid', 'ppid', 'startTicks'])
                    assert.equal(
                        row[field],
                        samples[0][role][field],
                        'Process switched within the observed case.',
                    );
        }
        assert.notEqual(sample.main.pid, sample.renderer.pid);
    }
    exact(termination, ['scope', 'code', 'signal']);
    assert.deepEqual(termination, { scope: 'direct-child-only', code: 0, signal: null });
    return Object.freeze({
        status: 'diagnostic-only',
        releaseAcceptance: false,
        measuredCoverage: false,
        sha256: createHash('sha256').update(bytes).digest('hex'),
    });
}

export const APPIMAGE_STOCK_REPEAT_BYTES = 33 * 1024 ** 2;
export const APPIMAGE_STOCK_REPEAT_ROUNDS = 2;

export function consumeAppImageRepeatedOperations(bytes, expected) {
    assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= 32768);
    const x = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    assert.ok(Buffer.from(JSON.stringify(x) + '\n').equals(bytes));
    exact(x, [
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
    ]);
    assert.deepEqual(
        [x.schemaVersion, x.kind, x.status, x.releaseAcceptance, x.measuredCoverage, x.mode],
        [1, 'appimage-stock-repeat-observation', 'diagnostic-only', false, false, 'unforced'],
    );
    exact(x.loader, ['ssh2Entry', 'optionalSshCacheAbsent', 'asarSHA256', 'packedSshPinsVerified']);
    assert.deepEqual(x.loader, {
        ssh2Entry: 'node_modules/ssh2/lib/index.js',
        optionalSshCacheAbsent: true,
        asarSHA256: expected.runtime.asarSHA256,
        packedSshPinsVerified: true,
    });
    exact(x.catalog, ['samePhysicalSQLite', 'retiredOnNormalClose', 'identitySHA256']);
    assert.equal(x.catalog.samePhysicalSQLite, true);
    assert.equal(x.catalog.retiredOnNormalClose, true);
    assert.match(x.catalog.identitySHA256, hex64);
    assert.ok(Array.isArray(x.rounds) && Array.isArray(expected.captureRecords));
    assert.equal(x.rounds.length, APPIMAGE_STOCK_REPEAT_ROUNDS);
    assert.equal(expected.captureRecords.length, APPIMAGE_STOCK_REPEAT_ROUNDS);
    const ids = new Set(),
        saved = new Set(),
        digests = new Set();
    let previousTime = -1,
        processes;
    for (const [i, row] of x.rounds.entries()) {
        exact(row, ['ordinal', 'input', 'cancel', 'saved', 'samples']);
        assert.equal(row.ordinal, i);
        exact(row.input, ['captureId', 'rawBytes', 'rawSHA256']);
        assert.match(row.input.captureId, /^[a-f0-9-]{36}$/);
        assert.equal(row.input.rawBytes, APPIMAGE_STOCK_REPEAT_BYTES);
        assert.match(row.input.rawSHA256, hex64);
        assert.ok(!ids.has(row.input.captureId) && !digests.has(row.input.rawSHA256));
        ids.add(row.input.captureId);
        digests.add(row.input.rawSHA256);
        assert.deepEqual(row.input, expected.captureRecords[i].input);
        exact(row.cancel, [
            'modalConfirmed',
            'stockCancelJoined',
            'destinationUnchanged',
            'temporaryAbsent',
        ]);
        assert.deepEqual(Object.values(row.cancel), [true, true, true, true]);
        exact(row.saved, ['bytes', 'sha256']);
        assert.deepEqual(row.saved, expected.captureRecords[i].saved);
        assert.ok(
            positive(row.saved.bytes) &&
                row.saved.bytes > APPIMAGE_STOCK_REPEAT_BYTES &&
                row.saved.bytes <= 128 * 1024 ** 2 &&
                hex64.test(row.saved.sha256) &&
                !saved.has(row.saved.sha256),
        );
        saved.add(row.saved.sha256);
        const projection = Buffer.from(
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
                samples: row.samples,
                termination: x.termination,
            }) + '\n',
        );
        consumeAppImageMemoryObservation(projection, expected);
        for (const sample of row.samples) {
            assert.ok(sample.elapsedMs > previousTime, 'Nonmonotonic work/checkpoint order.');
            previousTime = sample.elapsedMs;
            const identities = [sample.main, sample.renderer].map((v) => [
                v.pid,
                v.ppid,
                v.startTicks,
            ]);
            if (processes)
                assert.deepEqual(identities, processes, 'Processes changed between rounds.');
            else processes = identities;
        }
    }
    return Object.freeze({
        status: 'diagnostic-only',
        releaseAcceptance: false,
        measuredCoverage: false,
        sha256: createHash('sha256').update(bytes).digest('hex'),
    });
}
