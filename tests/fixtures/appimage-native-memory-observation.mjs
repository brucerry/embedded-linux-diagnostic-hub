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
