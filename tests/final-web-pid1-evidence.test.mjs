import assert from 'node:assert/strict';
import test from 'node:test';
import { consumeFinalWebStartupEvidence } from '../scripts/lib/final-web-startup-evidence.mjs';
import { startupEvidenceFixture, canonical, sha } from './fixtures/final-web-startup-memory.mjs';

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
const consume = (f) => consumeFinalWebStartupEvidence(f.receipt, f.expected, f.read);

async function fixture() {
    const f = await startupEvidenceFixture();
    for (const [i, engine] of engines.entries()) {
        const startup = get(f, engine, 'startup');
        startup.observer.toolingCommit = f.expected.sourceCommit;
        const startupRef = add(f, engine, 'startup', startup);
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
function update(f, engine, role, fn) {
    const row = get(f, engine, role);
    fn(row);
    return add(f, engine, role, row);
}
test('all three startup and exact PID1 proof byte references correlate, never qualify', async () => {
    const f = await fixture();
    const result = await consume(f);
    assert.deepEqual(result, {
        status: 'startup-and-pid1-retirement-correlated-unqualified',
        observedRetirementEngines: engines,
        jobAttribution: 'recorded-job-only-unverified',
        releaseAcceptance: false,
    });
    f.expected.webObserverJob = {
        repository: 'brucerry/embedded-linux-diagnostic-hub',
        runId: f.expected.runId,
        runAttempt: f.expected.runAttempt,
        jobId: '222',
        jobKey: f.record.context.jobKey,
        sourceCommit: f.expected.sourceCommit,
    };
    assert.equal((await consume(f)).jobAttribution, 'matched-independent-job-selection');
    f.expected.webObserverJob.repository = 'foreign/example';
    await assert.rejects(consume(f), /independently selected hosted job/);
    f.expected.webObserverJob.repository = 'brucerry/embedded-linux-diagnostic-hub';
    f.expected.webObserverJob.jobId = '123456';
    await assert.rejects(consume(f), /independently selected hosted job/);
});
test('requires a complete and correctly placed proof for every engine', async () => {
    const f = await fixture();
    const firefox = f.receipt.cases.find((item) => item.id === 'web-firefox');
    firefox.evidence.pop();
    await assert.rejects(consume(f), /must cover all three engines/);
    const g = await fixture();
    const chromium = g.receipt.cases.find((item) => item.id === 'web-chromium');
    g.receipt.cases.find((item) => item.id === 'web-webkit').evidence.push(chromium.evidence.pop());
    await assert.rejects(consume(g), /belongs to the wrong case/);
});
for (const [name, change] of [
    [
        'worker signal',
        (v) => {
            v.directObserver.signal = 'SIGKILL';
        },
    ],
    [
        'worker PID',
        (v) => {
            v.directObserver.pid = 5;
        },
    ],
    [
        'worker start ticks',
        (v) => {
            v.directObserver.startTicks = '84';
        },
    ],
    [
        'PID1 namespace',
        (v) => {
            v.namespaceInit.namespaceInode = '10099';
        },
    ],
    [
        'PID1 baseline',
        (v) => {
            v.baselinePids[1].push(8);
        },
    ],
    [
        'unreaped zombie or live PID',
        (v) => {
            v.postClosePids[1].push(8);
        },
    ],
    [
        'missing second census',
        (v) => {
            v.postClosePids.pop();
        },
    ],
    [
        'signalled adoption',
        (v) => {
            v.adoptedReaped.signalled++;
        },
    ],
    [
        'nonzero adoption',
        (v) => {
            v.adoptedReaped.nonzero++;
        },
    ],
    [
        'arbitrary engine reference',
        (v) => {
            v.directBrowser.name = 'firefox-direct-browser.json';
        },
    ],
    [
        'changed direct bytes',
        (v) => {
            v.directBrowser.sha256 = 'a'.repeat(64);
        },
    ],
    [
        'changed startup bytes',
        (v) => {
            v.startup.sha256 = 'a'.repeat(64);
        },
    ],
    [
        'false publication label',
        (v) => {
            v.releaseAcceptance = true;
        },
    ],
])
    test('rehashing the receipt cannot launder ' + name, async () => {
        const f = await fixture();
        update(f, 'chromium', 'namespace-retirement', change);
        await assert.rejects(consume(f));
    });

test('independent service selection and byte bindings reject a different observer or source', async () => {
    for (const modify of [
        (startup) => {
            startup.observer.jobId = '444';
        },
        (startup) => {
            startup.observer.runId = '444';
        },
        (startup) => {
            startup.observer.toolingCommit = 'd'.repeat(40);
        },
        (startup) => {
            startup.selectedSource.tree = 'd'.repeat(40);
        },
    ]) {
        const f = await fixture();
        const startup = update(f, 'firefox', 'startup', modify);
        const direct = update(f, 'firefox', 'direct-browser', (v) => {
            v.startupSHA256 = startup.sha256;
        });
        update(f, 'firefox', 'namespace-retirement', (v) => {
            v.startup = startup;
            v.directBrowser = direct;
        });
        await assert.rejects(consume(f));
    }
});
test('fully rehashed direct-browser abnormal exit and reused namespace still reject', async () => {
    const f = await fixture();
    const failed = update(f, 'chromium', 'direct-browser', (v) => {
        v.directBrowser.exit.code = 1;
    });
    update(f, 'chromium', 'namespace-retirement', (v) => {
        v.directBrowser = failed;
    });
    await assert.rejects(consume(f));
    const g = await fixture();
    const duplicated = update(g, 'webkit', 'direct-browser', (v) => {
        v.namespaceObserver.namespaceInode = '10000';
    });
    update(g, 'webkit', 'namespace-retirement', (v) => {
        v.namespaceInit.namespaceInode = '10000';
        v.directBrowser = duplicated;
    });
    await assert.rejects(consume(g), /reused a PID namespace/);
});
