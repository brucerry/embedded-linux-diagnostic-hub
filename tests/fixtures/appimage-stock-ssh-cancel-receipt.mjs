// Read-only verifier for the stock native SSH streaming cancellation, same-generation reuse and retirement.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const stages = [
    'startup',
    'ssh-ready',
    'active-stream-durable',
    'cancel-drained',
    'fresh-stream-joined',
    'ssh-closed',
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
export function consumeStockSshCancelDiagnostic(censusBytes, pid1Bytes, expected) {
    const { commit, tree, runId, archiveSHA256, pid1SHA256 } = expected;
    assert.ok(decimal(runId));
    assert.ok([commit, tree].every((value) => typeof value === 'string' && git.test(value)));
    assert.ok(
        [archiveSHA256, pid1SHA256].every((value) => typeof value === 'string' && sha.test(value)),
    );
    const pid1 = parse(pid1Bytes, 256 * 1024);
    assert.equal(digest(pid1Bytes), pid1SHA256);
    assert.deepEqual(
        [pid1.schema, pid1.source, pid1.tree, pid1.archiveSHA256, pid1.releaseAcceptance],
        ['stock-appimage-private-pid1-ssh-cancel/v1', commit, tree, archiveSHA256, false],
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
            'stock-AppImage-ssh-stream-cancel-durable-prefix-reuse',
            false,
            false,
            false,
            false,
        ],
    );
    assert.deepEqual(
        [
            census.source.commit,
            census.source.tree,
            census.source.runId,
            census.source.runAttempt,
            census.package.sha256,
        ],
        [commit, tree, runId, '1', archiveSHA256],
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
    assert.deepEqual(census.diagnostic, {
        firstCompletion: 'cancelled',
        secondCompletion: 'exit',
        secondExit: 0,
        sameGeneration: true,
        sameConnection: true,
        oldOwnerRejected: true,
        nativeBytesVerified: true,
        retiredOwnedCaptures: 2,
        peer: {
            firstClosedByStockWithoutFixtureExit: true,
            secondClosedOrdinarily: true,
            closedSessions: 2,
            heldPrefixSHA256: '0628fe92731398f18c8fdb4a9c99f6101342fbe6ae17fd2975582b77fc366c46',
            secondStdoutSHA256: 'e08a3f007cf14f35be770a05273cb4d3fc489a30ec15c2c3f9bc19f47c819d3a',
            secondStderrSHA256: 'f3dfb10857cb401d4c31af97c588c9855473034391024fe25a23dd5a6b62dc6a',
        },
        target: {
            closed: true,
            activeClients: 0,
            activeChannels: 0,
            activeSockets: 0,
            accepted: 1,
            clients: 1,
        },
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
    let exactMain;
    let exactRenderer;
    for (const [index, entry] of census.checkpointCoverage.entries()) {
        assert.ok(
            Number.isSafeInteger(entry.elapsedMs) &&
                entry.elapsedMs >= earlier &&
                entry.elapsedMs <= 180000,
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
        if (exactMain) assert.deepEqual(identities[0], exactMain);
        exactMain = identities[0];
        if (exactRenderer) assert.deepEqual(identities[1], exactRenderer);
        exactRenderer = identities[1];
    }
    return Object.freeze({
        status: 'diagnostic-only',
        releaseAcceptance: false,
        diagnostic: Object.freeze({
            ...census.diagnostic,
            peer: Object.freeze(census.diagnostic.peer),
            target: Object.freeze(census.diagnostic.target),
        }),
        source: commit,
        custodySHA256: pid1SHA256,
    });
}
