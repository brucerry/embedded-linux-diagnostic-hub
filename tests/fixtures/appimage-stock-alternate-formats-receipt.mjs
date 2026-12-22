// Read-only verifier for the one-shot stock alternate-format diagnostic.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const stages = [
    'startup',
    'ready',
    'capture-joined',
    'csv-joined',
    'markdown-joined',
    'text-joined',
    'retired',
];
const formats = ['csv', 'markdown', 'text'];
const rawBytes = 33 * 1024 ** 2;
const sha = /^[a-f0-9]{64}$/;
const git = /^[a-f0-9]{40}$/;
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const validPid = (pid) => Number.isSafeInteger(pid) && pid > 1;
const decimal = (ticks) => typeof ticks === 'string' && /^[1-9][0-9]*$/.test(ticks);

function parse(bytes, limit) {
    assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= limit);
    assert.equal(bytes.at(-1), 10);
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

// expected is independently acquired custody metadata; do not derive it from these inputs.
export function consumeStockAlternateFormatsDiagnostic(censusBytes, pid1Bytes, expected) {
    const { commit, tree, archiveSHA256, pid1SHA256 } = expected;
    assert.ok([commit, tree].every((value) => typeof value === 'string' && git.test(value)));
    assert.ok(
        [archiveSHA256, pid1SHA256].every((value) => typeof value === 'string' && sha.test(value)),
    );
    const pid1 = parse(pid1Bytes, 256 * 1024);
    assert.equal(digest(pid1Bytes), pid1SHA256);
    assert.deepEqual(
        [pid1.schema, pid1.source, pid1.tree, pid1.archiveSHA256, pid1.releaseAcceptance],
        ['stock-appimage-private-pid1-alternate-formats/v1', commit, tree, archiveSHA256, false],
    );
    assert.deepEqual(
        [pid1.workerExit, pid1.selfOnlyBeforeExit, pid1.wholeNamespaceCensus],
        [0, true, true],
    );
    assert.ok(validPid(pid1.worker));
    assert.ok(Array.isArray(pid1.adoptedWaits) && pid1.adoptedWaits.length <= 96);
    assert.ok(pid1.adoptedWaits.every((row) => validPid(row.pid) && row.exitCode === 0));
    const validNamespace = (pair) =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        pair.every((v) => Number.isSafeInteger(v) && v > 0);
    assert.ok(validNamespace(pid1.namespace) && validNamespace(pid1.outerNamespace));
    assert.notDeepEqual(pid1.namespace, pid1.outerNamespace);
    const census = parse(censusBytes, 512 * 1024);
    assert.equal(digest(censusBytes), pid1.captureCensusSHA256);
    assert.deepEqual(
        [
            census.schemaVersion,
            census.kind,
            census.status,
            census.exactScope,
            census.releaseAcceptance,
            census.wholeGroupVerified,
            census.loaderQualified,
            census.forcedGC,
        ],
        [
            1,
            'stock-linux-observed-census',
            'diagnostic-only',
            'stock-AppImage-native-selected-csv-markdown-text',
            false,
            false,
            false,
            false,
        ],
    );
    assert.deepEqual(
        [census.source.commit, census.source.tree, census.package.sha256],
        [commit, tree, archiveSHA256],
    );
    assert.deepEqual(
        [census.runtime.sandbox, census.runtime.packageApp, census.retirement.knownRetired],
        [true, true, true],
    );
    assert.equal(census.package.name, 'Diagnostic-Hub-linux-x64.AppImage');
    assert.ok(
        Number.isSafeInteger(census.package.bytes) &&
            census.package.bytes > 0 &&
            census.package.bytes <= 512 * 1024 ** 2,
    );
    assert.equal(typeof census.runtime.asarSHA256, 'string');
    assert.match(census.runtime.asarSHA256, sha);
    assert.deepEqual(census.loader, {
        ssh2Entry: 'node_modules/ssh2/lib/index.js',
        optionalSshCacheAbsent: true,
        asarSHA256: census.runtime.asarSHA256,
        packedSshPinsVerified: true,
    });
    const input = census.selectedCapture;
    assert.equal(typeof input.captureId, 'string');
    assert.match(input.captureId, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
    assert.equal(input.rawBytes, rawBytes);
    assert.equal(typeof input.rawSHA256, 'string');
    assert.match(input.rawSHA256, sha);
    assert.ok(Array.isArray(census.exports));
    assert.deepEqual(
        census.exports.map((entry) => entry.format),
        formats,
    );
    const seen = new Set();
    const outputs = census.exports.map((entry) => {
        assert.ok(
            Number.isSafeInteger(entry.bytes) &&
                entry.bytes > rawBytes &&
                entry.bytes <= 128 * 1024 ** 2,
        );
        assert.equal(typeof entry.sha256, 'string');
        assert.match(entry.sha256, sha);
        assert.ok(!seen.has(entry.sha256));
        seen.add(entry.sha256);
        assert.equal(entry.reconstructedContentSHA256, input.rawSHA256);
        assert.equal(entry.retired, true);
        return Object.freeze({
            format: entry.format,
            bytes: entry.bytes,
            sha256: entry.sha256,
            reconstructedContentSHA256: entry.reconstructedContentSHA256,
        });
    });
    assert.deepEqual(
        pid1.checkpoints.map((entry) => entry.stage),
        stages,
    );
    assert.deepEqual(
        census.checkpointCoverage.map((entry) => entry.stage),
        stages,
    );
    let earlier = -1;
    let remembered;
    for (const [index, entry] of census.checkpointCoverage.entries()) {
        assert.ok(
            Number.isSafeInteger(entry.elapsedMs) &&
                entry.elapsedMs >= earlier &&
                entry.elapsedMs <= 480000,
        );
        earlier = entry.elapsedMs;
        const rows = pid1.checkpoints[index].rows;
        assert.ok(Array.isArray(rows) && rows.length >= 4 && rows.length <= 96);
        assert.equal(rows[0].pid, 1);
        assert.equal(new Set(rows.map((row) => row.pid)).size, rows.length);
        assert.ok(
            rows.some((row) => row.pid === pid1.worker && row.parent === 1 && row.zombie === false),
        );
        assert.ok(Array.isArray(entry.rows) && entry.rows.length >= 2 && entry.rows.length <= 96);
        const identities = ['main', 'window-renderer'].map((role) => {
            const found = entry.rows.filter((row) => row.role === role);
            assert.equal(found.length, 1);
            const { pid, ppid, startTicks } = found[0];
            assert.ok(validPid(pid) && validPid(ppid) && decimal(startTicks));
            assert.ok(
                rows.some(
                    (row) =>
                        row.pid === pid &&
                        row.parent === ppid &&
                        row.startTicks === startTicks &&
                        row.zombie === false,
                ),
            );
            return [pid, ppid, startTicks];
        });
        assert.notEqual(identities[0][0], identities[1][0]);
        if (remembered) assert.deepEqual(identities, remembered);
        remembered = identities;
    }
    return Object.freeze({
        status: 'diagnostic-only',
        releaseAcceptance: false,
        capture: Object.freeze({
            id: input.captureId,
            bytes: input.rawBytes,
            sha256: input.rawSHA256,
        }),
        outputs: Object.freeze(outputs),
        source: commit,
        custodySHA256: pid1SHA256,
    });
}
