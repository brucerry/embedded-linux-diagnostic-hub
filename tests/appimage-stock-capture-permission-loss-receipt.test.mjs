import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { consumeStockCapturePermissionLossDiagnostic } from './fixtures/appimage-stock-capture-permission-loss-receipt.mjs';

const stages = [
    'startup',
    'prefix-joined',
    'loss-joined',
    'positive-joined',
    'reopened',
    'reopen-cleaned',
];
const capture = {
    cause: 'permission',
    kernelCanary: 'EACCES',
    unchangedJournal: true,
    reopenedVerified: true,
    observedBytes: 49152,
    committedBytes: 32768,
    soundCaptureBytes: 4096,
    prefixSHA256: createHash('sha256').update(Buffer.alloc(32768, 0x50)).digest('hex'),
    soundSHA256: createHash('sha256').update(Buffer.alloc(4096, 0x52)).digest('hex'),
    nativeJournalSHA256: 'e'.repeat(64),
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
        schema: 'stock-appimage-private-pid1-capture-permission-loss/v1',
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
        checkpoints: stages.map((stage, i) => ({
            stage,
            rows: [
                [1, 0],
                [2, 1],
                [i < 4 ? 3 : 5, 2],
                [i < 4 ? 4 : 6, i < 4 ? 3 : 5],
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
        exactScope: 'stock-AppImage-native-journal-write-permission-loss',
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
        capture: { ...capture },
        launches: [
            { ordinal: 1, pid: 3, normalExit: true, rolesRetired: true },
            { ordinal: 2, pid: 5, normalExit: true, rolesRetired: true },
        ],
        checkpointCoverage: stages.map((stage, index) => ({
            stage,
            elapsedMs: index,
            rows: [
                {
                    pid: index < 4 ? 3 : 5,
                    ppid: 2,
                    startTicks: index < 4 ? '103' : '105',
                    role: 'main',
                },
                {
                    pid: index < 4 ? 4 : 6,
                    ppid: index < 4 ? 3 : 5,
                    startTicks: index < 4 ? '104' : '106',
                    role: 'window-renderer',
                },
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

test('synthetic stock permission-loss and reopen receipt is bound and remains diagnostic-only', () => {
    const args = synthetic();
    assert.deepEqual(consumeStockCapturePermissionLossDiagnostic(...args), {
        status: 'diagnostic-only',
        releaseAcceptance: false,
        capture,
        source: args[2].commit,
        custodySHA256: args[2].pid1SHA256,
    });
});

test('unbound, partial, falsely qualified, and shifted actor records fail closed', async (t) => {
    const entries = [
        [
            'scope inflation',
            (c) => {
                c.capture.actualSerial = true;
            },
        ],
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
            'quota masquerade',
            (c) => {
                c.capture.cause = 'quota';
            },
        ],
        [
            'wrong kernel errno',
            (c) => {
                c.capture.kernelCanary = 'EROFS';
            },
        ],
        [
            'no reopen',
            (c) => {
                c.capture.reopenedVerified = false;
            },
        ],
        [
            'changed prefix',
            (c) => {
                c.capture.prefixSHA256 = 'd'.repeat(64);
            },
        ],
        [
            'incorrect observation accounting',
            (c) => {
                c.capture.observedBytes = 32768;
            },
        ],
        [
            'changed journal',
            (c) => {
                c.capture.unchangedJournal = false;
            },
        ],
        [
            'wrong positive digest',
            (c) => {
                c.capture.soundSHA256 = 'd'.repeat(64);
            },
        ],
        [
            'same launch twice',
            (c) => {
                c.launches[1].pid = c.launches[0].pid;
            },
        ],
        [
            'second launch not retired',
            (c) => {
                c.launches[1].rolesRetired = false;
            },
        ],
        [
            'first role still live at reopen',
            (c, p) => {
                p.checkpoints[4].rows.push({ pid: 3, parent: 2, startTicks: '103', zombie: false });
            },
        ],
        [
            'missing loss checkpoint',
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
            assert.throws(() => consumeStockCapturePermissionLossDiagnostic(...synthetic(edit))),
        );
});
