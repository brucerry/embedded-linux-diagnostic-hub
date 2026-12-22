import { verifyStagedWebHistoricalReport } from '../scripts/lib/web-historical-report-evidence.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { startupEvidenceFixture, canonical, sha } from './fixtures/final-web-startup-memory.mjs';
import {
    assembleSameRunWebStage,
    inspectCurrentWebJob,
    verifyStagedWebNativeEvidence,
    WEB_JOB_REPOSITORY,
} from '../scripts/lib/web-same-run-stage.mjs';

const engines = ['chromium', 'firefox', 'webkit'];
const record = (name, bytes) => ({ name, bytes: bytes.length, sha256: sha(bytes) });

function add(f, engine, suffix, row) {
    const name = engine + '-' + suffix + '.json';
    const path = 'web/' + name,
        bytes = canonical(row);
    const item = f.receipt.cases.find((item) => item.id === 'web-' + engine);
    const values = item.evidence;
    const index = values.findIndex((entry) => entry.path === path);
    const reference = { path, bytes: bytes.length, sha256: sha(bytes) };
    f.files.set(path, bytes);
    if (index < 0) values.push(reference);
    else values[index] = reference;
    return record(name, bytes);
}
const get = (f, engine, role) => JSON.parse(f.files.get('web/' + engine + '-' + role + '.json'));

async function fixture() {
    const f = await startupEvidenceFixture({ retainStartupCases: true });
    for (const [i, engine] of engines.entries()) {
        const startup = get(f, engine, 'startup');
        assert.equal(startup.kind, 'final-web-startup-case');
        const startupRef = record(
            engine + '-startup.json',
            f.files.get('web/' + engine + '-startup.json'),
        );
        const namespaceInit = { pid: 1, startTicks: '90', namespaceInode: String(10000 + i) };
        const ordinary = { code: 0, signal: null };
        const direct = {
            schemaVersion: 2,
            scope: 'direct-browser-only-awaiting-pid1-proof',
            engine,
            startupSHA256: startupRef.sha256,
            namespaceObserver: {
                pid: 2,
                startTicks: '91',
                namespaceInode: namespaceInit.namespaceInode,
                reaperStartTicks: namespaceInit.startTicks,
            },
            directBrowser: {
                pid: 3,
                startTicks: '93',
                parent: 2,
                executable: {
                    basename: 'browser',
                    bytes: 10,
                    sha256: 'e'.repeat(64),
                    device: '1',
                    inode: '999999000000000001',
                },
                exit: { ...ordinary },
                close: { ...ordinary },
            },
            baselinePids: [
                [1, 2],
                [1, 2],
            ],
            activePids: [1, 2, 3, 9],
            postClosePids: null,
            sdk: {
                pageClosed: true,
                contextClosed: true,
                browserDisconnected: true,
                serverClosed: true,
            },
            releaseAcceptance: false,
        };
        add(f, engine, 'namespace-retirement', {
            schemaVersion: 1,
            kind: 'web-linux-pid1-wait-only-retirement/v1',
            engine,
            startup: startupRef,
            directBrowser: add(f, engine, 'direct-browser', direct),
            namespaceInit,
            directObserver: { pid: 2, startTicks: '91', exitCode: 0, signal: null },
            baselinePids: [[1], [1]],
            postClosePids: [[1], [1]],
            adoptedReaped: { ordinary: i, nonzero: 0, signalled: 0 },
            releaseAcceptance: false,
        });
    }
    return f;
}

function response(expected) {
    const route = expected.repository + '/actions/runs/' + expected.runId;
    return {
        id: Number(expected.jobId),
        run_id: Number(expected.runId),
        run_attempt: Number(expected.runAttempt),
        head_sha: expected.sourceCommit,
        name: expected.jobKey,
        run_url: 'https://api.github.com/repos/' + route,
        html_url: 'https://github.com/' + route + '/job/' + expected.jobId,
        status: 'in_progress',
        conclusion: null,
    };
}
async function stageFixture() {
    const f = await fixture();
    const context = f.record.context;
    const input = {
        archiveBytes: f.archiveBytes,
        checksumBytes: f.checksumBytes,
        buildRecordBytes: f.files.get('web/web-build.json'),
        context,
        observer: { ...f.observer, toolingCommit: context.sourceCommit },
    };
    const expected = { repository: WEB_JOB_REPOSITORY, jobId: f.observer.jobId, ...context };
    const service = response(expected);
    const retained = new Map(
        [...f.files]
            .filter(([name]) => name !== 'web/web-build.json')
            .map(([name, bytes]) => [name.slice(4), bytes]),
    );
    return {
        input,
        retained,
        service,
        expected,
        assemble: () => assembleSameRunWebStage(input, retained, canonical(service), expected),
    };
}
test('same-run stages exact archive bytes and process receipts without promotion', async () => {
    const f = await stageFixture();
    const { files, manifest } = await f.assemble();
    const zipped = files.get('release/Diagnostic-Hub-Web-0.6.0.zip');
    assert.ok(zipped.equals(f.input.archiveBytes));
    assert.equal(manifest.stagedAssets[0].sha256, sha(zipped));
    assert.equal(files.size, 13);
    assert.equal(manifest.retained.length, files.size);
    assert.equal(manifest.releaseAcceptance, false);
    assert.equal(manifest.status, 'exact-archive-startup-and-pid1-retirement-unqualified');
});
test('stage rejects altered archives, missing evidence, stale run and foreign public metadata', async () => {
    for (const change of [
        (f) => {
            f.input.archiveBytes[4] ^= 1;
        },
        (f) => {
            f.retained.delete('chromium-namespace-retirement.json');
        },
        (f) => {
            f.expected.sourceTree = 'f'.repeat(40);
        },
        (f) => {
            f.expected.runId = '77';
        },
        (f) => {
            f.service.html_url = 'https://github.com/not-the-owner/example';
        },
        (f) => {
            f.service.run_attempt = '1';
        },
        (f) => {
            f.service.status = 'completed';
        },
        (f) => {
            f.service.id++;
        },
        (f) => {
            f.service.head_sha = 'c'.repeat(40);
        },
        (f) => {
            const name = 'webkit-namespace-retirement.json';
            const row = JSON.parse(f.retained.get(name).toString());
            row.releaseAcceptance = true;
            f.retained.set(name, canonical(row));
        },
    ]) {
        const f = await stageFixture();
        change(f);
        await assert.rejects(f.assemble());
    }
});
test('job fields preserve exact numeric wire type without unsafe rounding', () => {
    const expected = {
        repository: WEB_JOB_REPOSITORY,
        sourceCommit: 'a'.repeat(40),
        runId: '999999999999999999',
        runAttempt: '1',
        jobKey: 'archive',
        jobId: '9007199254740993',
    };
    const raw = JSON.stringify(response(expected))
        .replace('"id":9007199254740992', '"id":9007199254740993')
        .replace('"run_id":1000000000000000000', '"run_id":999999999999999999');
    assert.equal(inspectCurrentWebJob(Buffer.from(raw), expected).jobId, expected.jobId);
    assert.throws(() =>
        inspectCurrentWebJob(
            Buffer.from(raw.replace('"id":9007199254740993', '"id":"9007199254740993"')),
            expected,
        ),
    );
    assert.throws(() =>
        inspectCurrentWebJob(
            Buffer.from(
                raw.replace('"id":9007199254740993', '"id":9007199254740993,"id":9007199254740993'),
            ),
            expected,
        ),
    );
});

test('outer writer bytes, wrapper custody and selected source/job cannot be replaced', async () => {
    for (const change of [
        (r) => r.observation,
        (r) => {
            r.retirement.contextRetirement = true;
            return r;
        },
        (r) => {
            r.observation.selectedSource.tree = 'f'.repeat(40);
            return r;
        },
        (r) => {
            r.observation.observer.jobId = '999';
            return r;
        },
        (r) => Buffer.from(JSON.stringify(r)),
    ]) {
        const f = await stageFixture(),
            name = 'chromium-startup.json';
        const changed = change(JSON.parse(f.retained.get(name)));
        f.retained.set(name, Buffer.isBuffer(changed) ? changed : canonical(changed));
        await assert.rejects(f.assemble());
    }
    const f = await stageFixture();
    const path = 'chromium-namespace-retirement.json';
    const row = JSON.parse(f.retained.get(path));
    const wrapper = JSON.parse(f.retained.get('chromium-startup.json'));
    row.startup = record('chromium-startup.json', canonical(wrapper.observation));
    f.retained.set(path, canonical(row));
    await assert.rejects(f.assemble());
});

async function consumerFixture() {
    const f = await stageFixture();
    const { files, manifest } = await f.assemble();
    const required = {
        ...f.expected,
        version: f.input.context.version,
        artifacts: manifest.stagedAssets,
    };
    const terminal = { ...f.service, status: 'completed', conclusion: 'success' };
    files.set('same-run-web-native-evidence.json', canonical(manifest));
    return {
        required,
        terminal,
        files,
        read: (path) => files.get(path),
    };
}
test('post-run consumer verifies exact assets and terminal job without granting release acceptance', async () => {
    const f = await consumerFixture();
    const result = await verifyStagedWebNativeEvidence(f.required, canonical(f.terminal), f.read);
    assert.equal(result.kind, 'independently-verified-web-native-staging-only');
    assert.equal(result.releaseAcceptance, false);
    assert.equal(result.memoryRequired.length, 4);
});
test('post-run consumer rejects stale or local-only service, wrong asset pins, and false coverage', async () => {
    for (const edit of [
        (f) => {
            f.terminal.status = 'in_progress';
            f.terminal.conclusion = null;
        },
        (f) => {
            f.terminal.conclusion = 'failure';
        },
        (f) => {
            f.terminal.id += 1;
        },
        (f) => {
            f.terminal.head_sha = 'e'.repeat(40);
        },
        (f) => {
            f.required.artifacts[0].sha256 = 'f'.repeat(64);
        },
        (f) => {
            f.required.sourceTree = 'f'.repeat(40);
        },
        (f) => {
            f.files.delete('web/firefox-direct-browser.json');
        },
        (f) => {
            f.files.set('service/public-job-observation.json', canonical(f.terminal));
        },
        (f) => {
            f.files.get('release/Diagnostic-Hub-Web-0.6.0.zip')[10] ^= 1;
        },
        (f) => {
            const path = 'same-run-web-native-evidence.json';
            const manifest = JSON.parse(f.files.get(path));
            manifest.missing = [];
            manifest.releaseAcceptance = true;
            f.files.set(path, canonical(manifest));
        },
    ]) {
        const f = await consumerFixture();
        edit(f);
        await assert.rejects(
            verifyStagedWebNativeEvidence(f.required, canonical(f.terminal), f.read),
        );
    }
});

test('historical receipt extension joins all three engines to exact terminal native evidence only', async () => {
    const f = await consumerFixture();
    const historicalArtifacts = {};
    const names = ['chromium', 'firefox', 'webkit'];
    const prepare = (name, row) => {
        const bytes = canonical(row);
        historicalArtifacts[name] = record(name, bytes).sha256;
        f.files.set('web/' + name + '-historical-report-io.json', bytes);
    };
    for (const name of names) {
        const direct = JSON.parse(f.files.get('web/' + name + '-direct-browser.json'));
        prepare(name, {
            kind: 'stock-web-historical-report-io',
            exports: [
                { bytes: 128, sha256: 'a'.repeat(64) },
                { bytes: 129, sha256: 'b'.repeat(64) },
            ],
            checkpoints: [
                'initial-observation',
                'after-rejected-replacement-export',
                'after-valid-replacement-export',
                'after-ordinary-reload',
            ].map((phase) => ({
                phase,
                role: 'direct-browser-process-only',
                pid: direct.directBrowser.pid,
                startTicks: direct.directBrowser.startTicks,
                rssBytes: 65536,
            })),
            acceptedReports: 2,
            rejectedReplacementPreserved: true,
            reloadObserved: true,
            transport: null,
            captureCatalog: null,
            indexedDBVersionchange: null,
            rendererAndWorkerMemory: null,
            gcMode: 'unforced-no-gc-command',
            fullMemorySoak: null,
            releaseAcceptance: false,
            engine: name,
            observer: {
                runId: f.required.runId,
                runAttempt: f.required.runAttempt,
                jobId: f.required.jobId,
                toolingCommit: f.required.sourceCommit,
            },
            selectedSource: {
                scope: 'web',
                version: f.required.version,
                runId: f.required.runId,
                runAttempt: f.required.runAttempt,
                jobKey: f.required.jobKey,
                sourceCommit: f.required.sourceCommit,
                sourceTree: f.required.sourceTree,
            },
            archiveSHA256: f.required.artifacts.find((x) => x.name.endsWith('.zip')).sha256,
            startupSHA256: direct.startupSHA256,
        });
    }
    const verify = (terminal = f.terminal) =>
        verifyStagedWebHistoricalReport(
            { ...f.required, historicalArtifacts },
            canonical(terminal),
            f.read,
        );
    const passed = await verify();
    assert.deepEqual(Object.keys(passed.engines), names);
    assert.equal(passed.releaseAcceptance, false);
    await assert.rejects(verify({ ...f.terminal, status: 'in_progress', conclusion: null }));
    const path = 'web/chromium-historical-report-io.json';
    const original = f.files.get(path);
    f.files.set(path, Buffer.from(original + ' '));
    await assert.rejects(verify());
    for (const mutate of [
        (row) => {
            row.releaseAcceptance = true;
        },
        (row) => {
            row.engine = 'firefox';
        },
        (row) => {
            row.fullMemorySoak = {};
        },
        (row) => {
            row.archiveSHA256 = '0'.repeat(64);
        },
        (row) => {
            row.startupSHA256 = '0'.repeat(64);
        },
        (row) => {
            row.observer.jobId = '123';
        },
        (row) => {
            row.selectedSource.sourceTree = '0'.repeat(40);
        },
        (row) => {
            row.checkpoints[1].startTicks = '123456789';
        },
        (row) => {
            row.checkpoints[1].rssBytes = 1;
        },
        (row) => {
            row.checkpoints.reverse();
        },
        (row) => {
            row.exports[1].sha256 = row.exports[0].sha256;
        },
    ]) {
        const row = JSON.parse(original);
        mutate(row);
        prepare('chromium', row);
        await assert.rejects(verify());
    }
});
