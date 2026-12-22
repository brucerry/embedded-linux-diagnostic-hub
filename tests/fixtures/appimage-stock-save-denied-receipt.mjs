// Read-only verifier for the one-shot stock pre-write denial diagnostic.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const stages = [
    'startup',
    'ready',
    'capture-joined',
    'cancel-joined',
    'failure-joined',
    'save-joined',
    'retired',
];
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
export function consumeStockSaveDeniedDiagnostic(censusBytes, pid1Bytes, expected) {
    const { commit, tree, archiveSHA256, pid1SHA256 } = expected;
    assert.ok([commit, tree].every((value) => typeof value === 'string' && git.test(value)));
    assert.ok(
        [archiveSHA256, pid1SHA256].every((value) => typeof value === 'string' && sha.test(value)),
    );
    const pid1 = parse(pid1Bytes, 256 * 1024);
    assert.equal(digest(pid1Bytes), pid1SHA256);
    assert.deepEqual(
        [pid1.schema, pid1.source, pid1.tree, pid1.archiveSHA256, pid1.releaseAcceptance],
        ['stock-appimage-private-pid1-export-denied/v1', commit, tree, archiveSHA256, false],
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
            'stock-AppImage-native-save-destination-denied',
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
    assert.equal(typeof census.captureReceiptSHA256, 'string');
    assert.match(census.captureReceiptSHA256, sha);
    assert.deepEqual(census.exportFailure, {
        kernelCanary: 'EACCES',
        sanitizedUI: true,
        destinationPreserved: true,
        noPartialOutput: true,
        capturePreserved: true,
        retryVerified: true,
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
                entry.elapsedMs <= 3600000,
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
        failure: 'stock-prewrite-destination-denied',
        source: commit,
        custodySHA256: pid1SHA256,
    });
}
