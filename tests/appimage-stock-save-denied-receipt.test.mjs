import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { consumeStockSaveDeniedDiagnostic } from './fixtures/appimage-stock-save-denied-receipt.mjs';

const stages = [
    'startup',
    'ready',
    'capture-joined',
    'cancel-joined',
    'failure-joined',
    'save-joined',
    'retired',
];
const hash = (input) => createHash('sha256').update(input).digest('hex');
const encode = (input) => Buffer.from(JSON.stringify(input) + '\n');

function synthetic(edit = () => {}) {
    const expected = {
        commit: 'a'.repeat(40),
        tree: 'b'.repeat(40),
        archiveSHA256: 'c'.repeat(64),
    };
    const pid1 = {
        schema: 'stock-appimage-private-pid1-export-denied/v1',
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
        exactScope: 'stock-AppImage-native-save-destination-denied',
        releaseAcceptance: false,
        wholeGroupVerified: false,
        loaderQualified: false,
        forcedGC: false,
        source: { commit: expected.commit, tree: expected.tree },
        package: { sha256: expected.archiveSHA256 },
        runtime: { sandbox: true, packageApp: true },
        retirement: { knownRetired: true },
        captureReceiptSHA256: 'd'.repeat(64),
        exportFailure: {
            kernelCanary: 'EACCES',
            sanitizedUI: true,
            destinationPreserved: true,
            noPartialOutput: true,
            capturePreserved: true,
            retryVerified: true,
        },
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

test('synthetic stock denial receipt is bound and remains diagnostic-only', () => {
    const args = synthetic();
    assert.deepEqual(consumeStockSaveDeniedDiagnostic(...args), {
        status: 'diagnostic-only',
        releaseAcceptance: false,
        failure: 'stock-prewrite-destination-denied',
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
            'cancel instead of denial',
            (c) => {
                c.exportFailure.kernelCanary = 'cancelled';
            },
        ],
        [
            'integer masquerading as boolean',
            (c) => {
                c.exportFailure.noPartialOutput = 1;
            },
        ],
        [
            'failed retry',
            (c) => {
                c.exportFailure.retryVerified = false;
            },
        ],
        [
            'missing failure checkpoint',
            (c) => {
                c.checkpointCoverage.splice(4, 1);
            },
        ],
        [
            'missing independent checkpoint',
            (c, p) => {
                p.checkpoints.splice(4, 1);
            },
        ],
        [
            'lost child',
            (c, p) => {
                p.checkpoints[4].rows[3].zombie = true;
            },
        ],
        [
            'reused PID',
            (c, p) => {
                c.checkpointCoverage[4].rows[1].startTicks = '999';
                p.checkpoints[4].rows[3].startTicks = '999';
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
            assert.throws(() => consumeStockSaveDeniedDiagnostic(...synthetic(edit))),
        );
});
