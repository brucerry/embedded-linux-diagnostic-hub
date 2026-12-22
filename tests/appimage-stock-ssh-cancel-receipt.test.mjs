import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { consumeStockSshCancelDiagnostic } from './fixtures/appimage-stock-ssh-cancel-receipt.mjs';

const stages = [
    'startup',
    'ssh-ready',
    'active-stream-durable',
    'cancel-drained',
    'fresh-stream-joined',
    'ssh-closed',
    'retired',
];
const diagnostic = {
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
};
const hash = (input) => createHash('sha256').update(input).digest('hex');
const encode = (input) => Buffer.from(JSON.stringify(input) + '\n');

function synthetic(edit = () => {}) {
    const expected = {
        commit: 'a'.repeat(40),
        runId: '10001',
        tree: 'b'.repeat(40),
        archiveSHA256: 'c'.repeat(64),
    };
    const pid1 = {
        schema: 'stock-appimage-private-pid1-ssh-cancel/v1',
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
        exactScope: 'stock-AppImage-ssh-stream-cancel-durable-prefix-reuse',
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

test('synthetic stock SSH cancel receipt is bound and remains diagnostic-only', () => {
    const args = synthetic();
    assert.deepEqual(consumeStockSshCancelDiagnostic(...args), {
        status: 'diagnostic-only',
        releaseAcceptance: false,
        diagnostic,
        source: args[2].commit,
        custodySHA256: args[2].pid1SHA256,
    });
});

test('synthetic mutated receipts are rejected even when rehashed consistently', async (t) => {
    const entries = [
        [
            'untrusted PID1 digest',
            (c, p, e) => {
                e.pid1SHA256 = '4'.repeat(64);
            },
        ],
        [
            'wrong inner digest',
            (c, p) => {
                p.captureCensusSHA256 = '4'.repeat(64);
            },
        ],
        [
            'wrong archive',
            (c) => {
                c.package.sha256 = '4'.repeat(64);
            },
        ],
        [
            'wrong run',
            (c) => {
                c.source.runId = '41';
            },
        ],
        [
            'rerun',
            (c) => {
                c.source.runAttempt = '2';
            },
        ],
        [
            'same namespace as host',
            (c, p) => {
                p.namespace = p.outerNamespace;
            },
        ],
        [
            'not retired',
            (c) => {
                c.retirement.knownRetired = false;
            },
        ],
        [
            'worker did not exit',
            (c, p) => {
                p.workerExit = 1;
            },
        ],
        [
            'unjoined PID1 worker',
            (c, p) => {
                p.checkpoints[2].rows[1].zombie = true;
            },
        ],
        [
            'release claim',
            (c) => {
                c.releaseAcceptance = true;
            },
        ],
        [
            'forced-GC claim',
            (c) => {
                c.forcedGC = true;
            },
        ],
        [
            'missing active durable point',
            (c) => {
                c.checkpointCoverage.splice(2, 1);
            },
        ],
        [
            'missing independent cancel point',
            (c, p) => {
                p.checkpoints.splice(3, 1);
            },
        ],
        [
            'new connection',
            (c) => {
                c.diagnostic.sameConnection = false;
            },
        ],
        [
            'new generation',
            (c) => {
                c.diagnostic.sameGeneration = false;
            },
        ],
        [
            'stale capability accepted',
            (c) => {
                c.diagnostic.oldOwnerRejected = false;
            },
        ],
        [
            'fixture synthesized exit',
            (c) => {
                c.diagnostic.peer.firstClosedByStockWithoutFixtureExit = false;
            },
        ],
        [
            'stream bytes changed',
            (c) => {
                c.diagnostic.peer.heldPrefixSHA256 = '4'.repeat(64);
            },
        ],
        [
            'second stream failed',
            (c) => {
                c.diagnostic.secondExit = 1;
            },
        ],
        [
            'second stderr missing',
            (c) => {
                delete c.diagnostic.peer.secondStderrSHA256;
            },
        ],
        [
            'channel leaked',
            (c) => {
                c.diagnostic.target.activeChannels = 1;
            },
        ],
        [
            'unexpected second client',
            (c) => {
                c.diagnostic.target.accepted = 2;
            },
        ],
        [
            'new renderer identity at cancel',
            (c, p) => {
                c.checkpointCoverage[3].rows[1].startTicks = '900';
                p.checkpoints[3].rows[3].startTicks = '900';
            },
        ],
        [
            'new main identity at cancel',
            (c, p) => {
                c.checkpointCoverage[3].rows[0].startTicks = '902';
                p.checkpoints[3].rows[2].startTicks = '902';
            },
        ],
        [
            'capability scope overclaim',
            (c) => {
                c.diagnostic.transportLossVerified = true;
            },
        ],
    ];
    for (const [name, edit] of entries) {
        await t.test(name, () =>
            assert.throws(() => consumeStockSshCancelDiagnostic(...synthetic(edit))),
        );
    }
});
