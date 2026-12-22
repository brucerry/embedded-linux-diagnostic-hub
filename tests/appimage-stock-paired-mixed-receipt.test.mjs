import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { consumeStockPairedMixedDiagnostic } from './fixtures/appimage-stock-paired-mixed-receipt.mjs';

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
const diagnostic = {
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
};
const hash = (input) => createHash('sha256').update(input).digest('hex');
const encode = (input) => Buffer.from(JSON.stringify(input) + '\n');

function synthetic(mode, edit = () => {}) {
    const expected = {
        commit: 'a'.repeat(40),
        runId: '10001',
        tree: 'b'.repeat(40),
        archiveSHA256: 'c'.repeat(64),
    };
    const pid1 = {
        schema: 'stock-appimage-private-pid1-mixed/v1',
        source: expected.commit,
        tree: expected.tree,
        archiveSHA256: expected.archiveSHA256,
        releaseAcceptance: false,
        mode,
        worker: 2,
        workerExit: 0,
        adoptedWaits: [],
        selfOnlyBeforeExit: true,
        wholeNamespaceCensus: true,
        namespace: [4, mode === 'normal' ? 101 : 102],
        outerNamespace: [4, 100],
        checkpoints: stages.map((stage) => ({
            stage,
            rows: [
                [1, 0],
                [2, 1],
                [3, 2],
                [4, 3],
            ].map(([pid, parent]) => ({
                pid,
                parent,
                startTicks: String(100 + pid),
                zombie: false,
            })),
        })),
    };
    const census = {
        mode,
        profileToken: (mode === 'normal' ? '1' : '2').repeat(32),
        forcedQualification: false,
        workloadIdentity: '9'.repeat(64),
        captureInput: {
            hitBytes: 32768,
            decoyBytes: 16384,
            hitSHA256: '2'.repeat(64),
            decoySHA256: '3'.repeat(64),
        },
        export: {
            kernelCanary: 'EACCES',
            destinationPreserved: true,
            noPartialOutput: true,
            exports: ['json', 'csv', 'markdown', 'text'].map((format, i) => ({
                format,
                retired: true,
                bytes: 100 + i,
                sha256: String(i).repeat(64),
            })),
        },
        ssh: {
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
        },
        schemaVersion: 1,
        kind: 'stock-linux-observed-census',
        status: 'diagnostic-only',
        exactScope: 'stock-AppImage-paired-short-mixed',
        releaseAcceptance: false,
        wholeGroupVerified: false,
        loaderQualified: false,
        forcedGC: false,
        source: {
            commit: expected.commit,
            tree: expected.tree,
            runId: expected.runId,
            runAttempt: '1',
        },
        package: {
            name: 'Diagnostic-Hub-linux-x64.AppImage',
            bytes: 90000000,
            sha256: expected.archiveSHA256,
        },
        runtime: { sandbox: true, packageApp: true, asarSHA256: 'd'.repeat(64) },
        loader: {
            ssh2Entry: 'node_modules/ssh2/lib/index.js',
            optionalSshCacheAbsent: true,
            asarSHA256: 'd'.repeat(64),
            packedSshPinsVerified: true,
        },
        retirement: { knownRetired: true },
        diagnostic: structuredClone(diagnostic),
        checkpointCoverage: stages.map((stage, index) => ({
            stage,
            elapsedMs: index,
            gc:
                mode !== 'normal' && ['startup', 'reload-retired', 'retired'].includes(stage)
                    ? collect()
                    : null,
            rows: [
                { pid: 3, ppid: 2, startTicks: '103', role: 'main' },
                { pid: 4, ppid: 3, startTicks: '104', role: 'window-renderer' },
            ],
        })),
    };
    edit(census, pid1, expected);
    const censusBytes = encode(census);
    pid1.captureCensusSHA256 ??= hash(censusBytes);
    const pid1Bytes = encode(pid1);
    expected.pid1SHA256 ??= hash(pid1Bytes);
    return [{ census: censusBytes, pid1: pid1Bytes }, expected];
}

function collect() {
    const m = { rss: 100, heapUsed: 9, heapTotal: 12, external: 4, arrayBuffers: 2 };
    const r = { usedSize: 12, totalSize: 18 };
    return {
        mode: 'forced-observed-main-and-window-renderer',
        main: {
            pid: 3,
            before: m,
            after: { ...m },
            acknowledged: true,
            noExposeGc: true,
            noListenerAdded: true,
        },
        renderer: { pid: 4, before: r, after: { ...r }, acknowledged: true },
    };
}
function pair(left = () => {}, right = () => {}) {
    const [normal, n] = synthetic('normal', left);
    const [forced, f] = synthetic('selective-forced', right);
    const { pid1SHA256, ...base } = n;
    return [
        normal,
        forced,
        { ...base, normalPID1SHA256: pid1SHA256, forcedPID1SHA256: f.pid1SHA256 },
    ];
}
test('synthetic pair gets only a diagnostic result', () => {
    const x = consumeStockPairedMixedDiagnostic(...pair());
    assert.equal(x.releaseAcceptance, false);
    assert.deepEqual(x.forcedTargets, ['main', 'window-renderer']);
});
test('rehashed incorrect pairs fail closed', async (t) => {
    const cases = [
        [
            'pinned namespace collapsed',
            (c, p) => {
                p.namespace = [4, 101];
            },
        ],
        [
            'different outer namespace',
            (c, p) => {
                p.outerNamespace = [4, 9];
            },
        ],
        [
            'profile token reused',
            (c) => {
                c.profileToken = '1'.repeat(32);
            },
        ],
        [
            'wrong mode',
            (c) => {
                c.mode = 'normal';
            },
        ],
        [
            'wrong run',
            (c) => {
                c.source.runId = '2';
            },
        ],
        [
            'new input digest',
            (c) => {
                c.captureInput.hitSHA256 = '9'.repeat(64);
            },
        ],
        [
            'wrong loader',
            (c) => {
                c.loader.optionalSshCacheAbsent = false;
            },
        ],
        [
            'vanished renderer',
            (c, p) => {
                p.checkpoints[6].rows[3].zombie = true;
            },
        ],
        [
            'wrong forced renderer',
            (c) => {
                c.checkpointCoverage[6].gc.renderer.pid = 3;
            },
        ],
        [
            'GC lost',
            (c) => {
                c.checkpointCoverage[6].gc = null;
            },
        ],
        [
            'GC listener added',
            (c) => {
                c.checkpointCoverage[6].gc.main.noListenerAdded = false;
            },
        ],
        [
            'GC on a busy stage',
            (c) => {
                c.checkpointCoverage[5].gc = collect();
            },
        ],
        [
            'non-EACCES result',
            (c) => {
                c.export.kernelCanary = 'ENOENT';
            },
        ],
        [
            'unexpected terminal SSH client',
            (c) => {
                c.ssh.target.activeClients = 1;
            },
        ],
        [
            'duplicate output hash',
            (c) => {
                c.export.exports[3].sha256 = c.export.exports[0].sha256;
            },
        ],
        [
            'native reader did not retire',
            (c) => {
                c.diagnostic.afterFdCount = 1;
            },
        ],
        [
            'forced qualification claim',
            (c) => {
                c.forcedQualification = true;
            },
        ],
        [
            'release qualification claim',
            (c) => {
                c.releaseAcceptance = true;
            },
        ],
    ];
    for (const [name, edit] of cases)
        await t.test(name, () =>
            assert.throws(() => consumeStockPairedMixedDiagnostic(...pair(undefined, edit))),
        );
    await t.test('normal GC disallowed', () =>
        assert.throws(() =>
            consumeStockPairedMixedDiagnostic(
                ...pair((c) => {
                    c.checkpointCoverage[0].gc = collect();
                }),
            ),
        ),
    );
    await t.test('independent digest required', () =>
        assert.throws(() =>
            consumeStockPairedMixedDiagnostic(
                ...pair(undefined, (c, p, e) => {
                    e.pid1SHA256 = 'f'.repeat(64);
                }),
            ),
        ),
    );
});
