import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { verifyStagedWebNativeEvidence, webEngines } from './web-same-run-stage.mjs';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sha256 = /^[a-f0-9]{64}$/;
const limit = 32768;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const phases = [
    'initial-observation',
    'after-rejected-replacement-export',
    'after-valid-replacement-export',
    'after-ordinary-reload',
];

function canonical(bytes) {
    const text = decoder.decode(bytes);
    const value = JSON.parse(text);
    assert.equal(text, JSON.stringify(value) + '\n');
    return value;
}

function keys(value, expected) {
    assert.deepEqual(Object.keys(value).sort(), [...expected].sort());
}

/** Native evidence is independently revalidated first, with the exact direct
 * browser bytes retained for the historical report joins. Historical receipts
 * need separately admitted digests: the native stage did not cover these files.
 * The caller owns service transport and independent digest custody. */
export async function verifyStagedWebHistoricalReport(wanted, terminalServiceBytes, read) {
    const { historicalArtifacts, ...source } = structuredClone(wanted);
    keys(historicalArtifacts, webEngines);
    for (const engine of webEngines) assert.match(historicalArtifacts[engine], sha256);
    assert.equal(new Set(Object.values(historicalArtifacts)).size, 3);
    const direct = new Map();
    const native = await verifyStagedWebNativeEvidence(
        source,
        terminalServiceBytes,
        async (name, maximum) => {
            const bytes = Buffer.from(await read(name, maximum));
            assert.ok(bytes.length > 0 && bytes.length <= maximum);
            const engine = webEngines.find(
                (value) => name === 'web/' + value + '-direct-browser.json',
            );
            if (engine) direct.set(engine, canonical(bytes));
            return bytes;
        },
    );
    assert.equal(direct.size, webEngines.length);
    const observer = {
        runId: native.job.runId,
        runAttempt: native.job.runAttempt,
        jobId: native.job.jobId,
        toolingCommit: native.job.sourceCommit,
    };
    const archive = source.artifacts.find(
        (asset) => asset.name === 'Diagnostic-Hub-Web-' + source.version + '.zip',
    );
    assert.ok(archive);
    const engines = {};
    for (const engine of webEngines) {
        const name = 'web/' + engine + '-historical-report-io.json';
        const bytes = await read(name, limit);
        assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= limit);
        assert.equal(hash(bytes), historicalArtifacts[engine]);
        const value = canonical(bytes);
        keys(value, [
            'kind',
            'exports',
            'checkpoints',
            'acceptedReports',
            'rejectedReplacementPreserved',
            'reloadObserved',
            'transport',
            'captureCatalog',
            'indexedDBVersionchange',
            'rendererAndWorkerMemory',
            'gcMode',
            'fullMemorySoak',
            'releaseAcceptance',
            'engine',
            'observer',
            'selectedSource',
            'archiveSHA256',
            'startupSHA256',
        ]);
        assert.equal(value.kind, 'stock-web-historical-report-io');
        assert.equal(value.engine, engine);
        assert.deepEqual(value.observer, observer);
        assert.deepEqual(value.selectedSource, native.context);
        assert.equal(value.archiveSHA256, archive.sha256);
        const proof = direct.get(engine);
        assert.equal(value.startupSHA256, proof.startupSHA256);
        assert.equal(value.acceptedReports, 2);
        assert.equal(value.rejectedReplacementPreserved, true);
        assert.equal(value.reloadObserved, true);
        for (const k of [
            'transport',
            'captureCatalog',
            'indexedDBVersionchange',
            'rendererAndWorkerMemory',
            'fullMemorySoak',
        ])
            assert.equal(value[k], null);
        assert.equal(value.gcMode, 'unforced-no-gc-command');
        assert.equal(value.releaseAcceptance, false);
        assert.ok(Array.isArray(value.exports) && value.exports.length === 2);
        for (const item of value.exports) {
            keys(item, ['sha256', 'bytes']);
            assert.match(item.sha256, sha256);
            assert.ok(
                Number.isSafeInteger(item.bytes) && item.bytes > 0 && item.bytes <= 512 * 1024,
            );
        }
        assert.notEqual(value.exports[0].sha256, value.exports[1].sha256);
        assert.ok(Array.isArray(value.checkpoints) && value.checkpoints.length === phases.length);
        for (const [i, row] of value.checkpoints.entries()) {
            keys(row, ['phase', 'role', 'pid', 'startTicks', 'rssBytes']);
            assert.equal(row.phase, phases[i]);
            assert.equal(row.role, 'direct-browser-process-only');
            assert.equal(row.pid, proof.directBrowser.pid);
            assert.equal(row.startTicks, proof.directBrowser.startTicks);
            assert.ok(
                Number.isSafeInteger(row.rssBytes) && row.rssBytes > 0 && row.rssBytes % 1024 === 0,
            );
        }
        engines[engine] = { bytes: bytes.length, sha256: hash(bytes), directBrowserRssOnly: true };
    }
    return {
        kind: 'independently-bound-web-stock-historical-report-diagnostic-only',
        engines,
        native,
        releaseAcceptance: false,
    };
}
