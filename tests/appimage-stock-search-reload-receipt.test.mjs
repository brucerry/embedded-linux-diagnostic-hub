import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { consumeStockSearchReloadDiagnostic } from './fixtures/appimage-stock-search-reload-receipt.mjs';

const stages = ['startup', 'catalog-joined', 'reader-held', 'reload-retired', 'catalog-restored'];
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

function synthetic(edit = () => {}) {
    const expected = {
        commit: 'a'.repeat(40),
        tree: 'b'.repeat(40),
        archiveSHA256: 'c'.repeat(64),
    };
    const pid1 = {
        schema: 'stock-appimage-private-pid1-search-reload/v1',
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
        exactScope: 'stock-AppImage-native-catalog-search-reload-reader',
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
        diagnostic: { ...diagnostic },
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

test('synthetic stock search and reload receipt is bound and remains diagnostic-only', () => {
    const args = synthetic();
    assert.deepEqual(consumeStockSearchReloadDiagnostic(...args), {
        status: 'diagnostic-only',
        releaseAcceptance: false,
        diagnostic,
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
            'no physical leased fd',
            (c) => {
                c.diagnostic.beforeFdCount = 0;
            },
        ],
        [
            'fd still open',
            (c) => {
                c.diagnostic.afterFdCount = 1;
            },
        ],
        [
            'delete allowed',
            (c) => {
                c.diagnostic.beforeDelete = 'ok';
            },
        ],
        [
            'stale pull accepted',
            (c) => {
                c.diagnostic.stalePull = 'ok';
            },
        ],
        [
            'no new document',
            (c) => {
                c.diagnostic.newDocument = false;
            },
        ],
        [
            'unrelated package main',
            (c) => {
                c.diagnostic.sameMain = false;
            },
        ],
        [
            'changed journal',
            (c) => {
                c.diagnostic.unchangedJournal = false;
            },
        ],
        [
            'late hit absent',
            (c) => {
                c.diagnostic.lateSearchRows = 0;
            },
        ],
        [
            'unexpected false match',
            (c) => {
                c.diagnostic.noMatchRows = 1;
            },
        ],
        [
            'no fresh search',
            (c) => {
                c.diagnostic.newSearchJoined = false;
            },
        ],
        [
            'hide claim out of scope',
            (c) => {
                c.diagnostic.hideOwnerRetired = true;
            },
        ],
        [
            'missing reader-held checkpoint',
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
            assert.throws(() => consumeStockSearchReloadDiagnostic(...synthetic(edit))),
        );
});

test('accepts a normally owned renderer replacement during actual document reload', () => {
    const args = synthetic((c, p) => {
        for (const index of [3, 4]) {
            c.checkpointCoverage[index].rows[1].pid = 5;
            c.checkpointCoverage[index].rows[1].startTicks = '105';
            p.checkpoints[index].rows[3].pid = 5;
            p.checkpoints[index].rows[3].startTicks = '105';
        }
    });
    assert.equal(consumeStockSearchReloadDiagnostic(...args).diagnostic.newDocument, true);
});
