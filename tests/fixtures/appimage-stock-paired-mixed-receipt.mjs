// Read-only verifier for the stock AppImage same-package normal/forced mixed diagnostics.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const stages = [
    'startup',
    'ssh-ready',
    'collection-joined',
    'ssh-closed',
    'catalog-joined',
    'reader-held',
    'reload-retired',
    'catalog-restored',
    'export-denied',
    'exports-joined',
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
function consumeStockMixedMode(censusBytes, pid1Bytes, expected, mode) {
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
        ['stock-appimage-private-pid1-mixed/v1', commit, tree, archiveSHA256, false],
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
    assert.equal(pid1.mode, mode);
    assert.equal(census.mode, mode);
    assert.equal(census.forcedQualification, false);
    assert.match(census.profileToken, /^[a-f0-9]{32}$/);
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
            'stock-AppImage-paired-short-mixed',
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
        initialRows: 2,
        lateSearchRows: 1,
        noMatchRows: 0,
        restoredRows: 2,
        beforeFdCount: 1,
        afterFdCount: 0,
        beforeDelete: 'busy',
        stalePull: 'busy',
        sameMain: true,
        newDocument: true,
        unchangedJournal: true,
        newSearchJoined: true,
    });
    const ssh = {
        collection: {
            probeCount: 36,
            commandCount: 41,
            planSHA256: 'd0c39701fdf80336dac9afa9359067812fb62a6322924d5682fffb85236b74a3',
            resultsSHA256: '3e8a331e8f109e8fbac149f344593d4e812a219b3af421ad174f5ab4fdc4f987',
        },
        target: {
            closed: true,
            activeClients: 0,
            activeChannels: 0,
            activeSockets: 0,
            accepted: 1,
            clients: 1,
        },
    };
    assert.deepEqual(census.ssh.collection, ssh.collection);
    assert.deepEqual(census.ssh.target, ssh.target);
    const inputs = [census.captureInput.hitSHA256, census.captureInput.decoySHA256];
    assert.ok(inputs.every((v) => typeof v === 'string' && sha.test(v)));
    assert.notEqual(...inputs);
    assert.deepEqual(
        [census.captureInput.hitBytes, census.captureInput.decoyBytes],
        [32768, 16384],
    );
    assert.match(census.workloadIdentity, sha);
    const output = census.export;
    assert.deepEqual(
        [output.kernelCanary, output.destinationPreserved, output.noPartialOutput],
        ['EACCES', true, true],
    );
    assert.deepEqual(
        output.exports.map((x) => x.format),
        ['json', 'csv', 'markdown', 'text'],
    );
    const hashes = output.exports.map((x) => {
        assert.ok(
            x.retired === true &&
                Number.isSafeInteger(x.bytes) &&
                x.bytes > 0 &&
                x.bytes <= 128 * 1024 ** 2,
        );
        assert.match(x.sha256, sha);
        return x.sha256;
    });
    assert.equal(new Set(hashes).size, 4);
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
    let originalRenderer, reloadedRenderer;
    const forcedStages = new Set(['startup', 'reload-retired', 'retired']);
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
        if (index < 6) {
            if (originalRenderer) assert.deepEqual(identities[1], originalRenderer);
            originalRenderer = identities[1];
        } else {
            if (reloadedRenderer) assert.deepEqual(identities[1], reloadedRenderer);
            reloadedRenderer = identities[1];
        }
        const gc = entry.gc;
        if (mode === 'normal' || !forcedStages.has(entry.stage)) {
            assert.equal(gc, null);
        } else {
            assert.equal(gc.mode, 'forced-observed-main-and-window-renderer');
            assert.deepEqual(
                [gc.main.pid, gc.renderer.pid],
                identities.map((v) => v[0]),
            );
            assert.deepEqual(
                [
                    gc.main.acknowledged,
                    gc.renderer.acknowledged,
                    gc.main.noExposeGc,
                    gc.main.noListenerAdded,
                ],
                [true, true, true, true],
            );
            for (const moment of ['before', 'after']) {
                assert.ok(
                    ['rss', 'heapUsed', 'heapTotal', 'external', 'arrayBuffers'].every(
                        (metric) =>
                            Number.isSafeInteger(gc.main[moment][metric]) &&
                            gc.main[moment][metric] >= 0,
                    ),
                );
                const { usedSize, totalSize } = gc.renderer[moment];
                assert.ok(
                    Number.isSafeInteger(usedSize) &&
                        usedSize > 0 &&
                        Number.isSafeInteger(totalSize) &&
                        totalSize >= usedSize,
                );
            }
        }
    }
    return { census, pid1 };
}

export function consumeStockPairedMixedDiagnostic(normal, forced, expected) {
    const { normalPID1SHA256, forcedPID1SHA256, ...binding } = expected;
    assert.notEqual(normalPID1SHA256, forcedPID1SHA256);
    const left = consumeStockMixedMode(
        normal.census,
        normal.pid1,
        { ...binding, pid1SHA256: normalPID1SHA256 },
        'normal',
    );
    const right = consumeStockMixedMode(
        forced.census,
        forced.pid1,
        { ...binding, pid1SHA256: forcedPID1SHA256 },
        'selective-forced',
    );
    for (const field of [
        'package',
        'source',
        'runtime',
        'loader',
        'workloadIdentity',
        'captureInput',
    ])
        assert.deepEqual(left.census[field], right.census[field]);
    assert.notEqual(left.census.profileToken, right.census.profileToken);
    assert.deepEqual(left.pid1.outerNamespace, right.pid1.outerNamespace);
    assert.notDeepEqual(left.pid1.namespace, right.pid1.namespace);
    return Object.freeze({
        status: 'diagnostic-only',
        releaseAcceptance: false,
        source: binding.commit,
        normalPID1SHA256,
        forcedPID1SHA256,
        forcedTargets: Object.freeze(['main', 'window-renderer']),
    });
}
