import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { consumeStockDirectSshDiagnostic } from './fixtures/appimage-stock-direct-ssh-receipt.mjs';

const stages = ['startup', 'ssh-ready', 'collection-joined', 'ssh-closed'];
const collection = {
    probeCount: 36,
    commandCount: 41,
    planSHA256: 'd0c39701fdf80336dac9afa9359067812fb62a6322924d5682fffb85236b74a3',
    resultsSHA256: '3e8a331e8f109e8fbac149f344593d4e812a219b3af421ad174f5ab4fdc4f987',
};
const target = {
    closed: true,
    activeClients: 0,
    activeChannels: 0,
    activeSockets: 0,
    accepted: 1,
    clients: 1,
};
const hash = (input) => createHash('sha256').update(input).digest('hex');
const encode = (input) => Buffer.from(JSON.stringify(input) + '\n');

function synthetic(edit = () => {}) {
    const expected = {
        commit: 'a'.repeat(40),
        tree: 'b'.repeat(40),
        archiveSHA256: 'c'.repeat(64),
    };
    const pid1 = {
        schema: 'stock-appimage-private-pid1-direct-ssh/v1',
        source: expected.commit,
        tree: expected.tree,
        archiveSHA256: expected.archiveSHA256,
        releaseAcceptance: false,
        worker: 2,
        workerExit: 0,
        adoptedWaits: [],
        selfOnlyBeforeExit: true,
        wholeNamespaceCensus: true,
        namespace: [4, 101],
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
        schemaVersion: 1,
        kind: 'stock-linux-observed-census',
        status: 'diagnostic-only',
        exactScope: 'stock-AppImage-direct-loopback-ssh-collection',
        releaseAcceptance: false,
        wholeGroupVerified: false,
        loaderQualified: false,
        forcedGC: false,
        source: { commit: expected.commit, tree: expected.tree },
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
        collection: { ...collection },
        target: { ...target },
        checkpointCoverage: stages.map((stage, index) => ({
            stage,
            elapsedMs: index,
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
    return [censusBytes, pid1Bytes, expected];
}

test('synthetic stock direct SSH receipt is bound and remains diagnostic-only', () => {
    const args = synthetic();
    assert.deepEqual(consumeStockDirectSshDiagnostic(...args), {
        status: 'diagnostic-only',
        releaseAcceptance: false,
        collection,
        target,
        source: args[2].commit,
        custodySHA256: args[2].pid1SHA256,
    });
});

test('unbound, partial, falsely qualified, and shifted actor records fail closed', async (t) => {
    const entries = [
        [
            'custody digest',
            (c, p, e) => {
                e.pid1SHA256 = '4'.repeat(64);
            },
        ],
        [
            'report digest',
            (c, p) => {
                p.captureCensusSHA256 = '4'.repeat(64);
            },
        ],
        [
            'package digest',
            (c) => {
                c.package.sha256 = '4'.repeat(64);
            },
        ],
        [
            'source tree',
            (c) => {
                c.source.tree = '4'.repeat(40);
            },
        ],
        [
            'release claim',
            (c) => {
                c.releaseAcceptance = true;
            },
        ],
        [
            'whole-group claim',
            (c) => {
                c.wholeGroupVerified = true;
            },
        ],
        [
            'normal receipt substitute',
            (c) => {
                c.exactScope = 'release-artifact-stock-AppImage-diagnostic';
            },
        ],
        [
            'wrong command count',
            (c) => {
                c.collection.commandCount = 40;
            },
        ],
        [
            'wrong probe count',
            (c) => {
                c.collection.probeCount = 35;
            },
        ],
        [
            'wrong plan',
            (c) => {
                c.collection.planSHA256 = 'f'.repeat(64);
            },
        ],
        [
            'wrong returned result digest',
            (c) => {
                c.collection.resultsSHA256 = 'e'.repeat(64);
            },
        ],
        [
            'multiple clients',
            (c) => {
                c.target.clients = 2;
            },
        ],
        [
            'missing actual auth',
            (c) => {
                c.target.accepted = 0;
            },
        ],
        [
            'peer open',
            (c) => {
                c.target.closed = false;
            },
        ],
        [
            'live socket',
            (c) => {
                c.target.activeSockets = 1;
            },
        ],
        [
            'live client',
            (c) => {
                c.target.activeClients = 1;
            },
        ],
        [
            'live channel',
            (c) => {
                c.target.activeChannels = 1;
            },
        ],
        [
            'boolean masquerading as zero',
            (c) => {
                c.target.activeSockets = false;
            },
        ],
        [
            'unbound loader',
            (c) => {
                c.loader.asarSHA256 = 'f'.repeat(64);
            },
        ],
        [
            'missing collection checkpoint',
            (c) => {
                c.checkpointCoverage.splice(2, 1);
            },
        ],
        [
            'missing independent checkpoint',
            (c, p) => {
                p.checkpoints.splice(2, 1);
            },
        ],
        [
            'lost child',
            (c, p) => {
                p.checkpoints[2].rows[3].zombie = true;
            },
        ],
        [
            'reused PID',
            (c, p) => {
                c.checkpointCoverage[2].rows[1].startTicks = '999';
                p.checkpoints[2].rows[3].startTicks = '999';
            },
        ],
        [
            'failed normal retirement',
            (c, p) => {
                p.workerExit = 1;
            },
        ],
        [
            'non-private namespace',
            (c, p) => {
                p.namespace = p.outerNamespace;
            },
        ],
    ];
    for (const [label, edit] of entries)
        await t.test(label, () =>
            assert.throws(() => consumeStockDirectSshDiagnostic(...synthetic(edit))),
        );
});
