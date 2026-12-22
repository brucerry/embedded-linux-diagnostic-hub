import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { consumeStockAlternateFormatsDiagnostic } from './fixtures/appimage-stock-alternate-formats-receipt.mjs';

const stages = [
    'startup',
    'ready',
    'capture-joined',
    'csv-joined',
    'markdown-joined',
    'text-joined',
    'retired',
];
const rawBytes = 33 * 1024 ** 2;
const captureId = '01234567-89ab-4def-8123-456789abcdef';
const hash = (input) => createHash('sha256').update(input).digest('hex');
const encode = (input) => Buffer.from(JSON.stringify(input) + '\n');

function synthetic(edit = () => {}) {
    const expected = {
        commit: 'a'.repeat(40),
        tree: 'b'.repeat(40),
        archiveSHA256: 'c'.repeat(64),
    };
    const pid1 = {
        schema: 'stock-appimage-private-pid1-alternate-formats/v1',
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
        exactScope: 'stock-AppImage-native-selected-csv-markdown-text',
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
        selectedCapture: { captureId, rawBytes, rawSHA256: 'e'.repeat(64) },
        exports: ['csv', 'markdown', 'text'].map((format, index) => ({
            format,
            bytes: rawBytes + index + 1,
            sha256: String(index + 1).repeat(64),
            reconstructedContentSHA256: 'e'.repeat(64),
            retired: true,
        })),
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

test('synthetic stock alternate-format receipt is bound and remains diagnostic-only', () => {
    const args = synthetic();
    assert.deepEqual(consumeStockAlternateFormatsDiagnostic(...args), {
        status: 'diagnostic-only',
        releaseAcceptance: false,
        capture: { id: captureId, bytes: rawBytes, sha256: 'e'.repeat(64) },
        outputs: ['csv', 'markdown', 'text'].map((format, index) => ({
            format,
            bytes: rawBytes + index + 1,
            sha256: String(index + 1).repeat(64),
            reconstructedContentSHA256: 'e'.repeat(64),
        })),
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
            'JSON substitute',
            (c) => {
                c.exports[0].format = 'json';
            },
        ],
        [
            'ordered sequence',
            (c) => {
                c.exports.reverse();
            },
        ],
        [
            'duplicate format digest',
            (c) => {
                c.exports[1].sha256 = c.exports[0].sha256;
            },
        ],
        [
            'content digest mismatch',
            (c) => {
                c.exports[2].reconstructedContentSHA256 = 'f'.repeat(64);
            },
        ],
        [
            'stale output',
            (c) => {
                c.exports[1].retired = false;
            },
        ],
        [
            'small capture',
            (c) => {
                c.selectedCapture.rawBytes -= 1;
            },
        ],
        [
            'too-small output',
            (c) => {
                c.exports[0].bytes = rawBytes;
            },
        ],
        [
            'unsafe output size',
            (c) => {
                c.exports[0].bytes = 129 * 1024 ** 2;
            },
        ],
        [
            'unbound loader',
            (c) => {
                c.loader.asarSHA256 = 'f'.repeat(64);
            },
        ],
        [
            'missing format checkpoint',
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
            assert.throws(() => consumeStockAlternateFormatsDiagnostic(...synthetic(edit))),
        );
});
