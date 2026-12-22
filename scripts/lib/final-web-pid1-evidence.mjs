import assert from 'node:assert/strict';
import { validateLinuxWebRetirement } from './linux-web-namespace-retirement.mjs';

const engines = ['chromium', 'firefox', 'webkit'];
const digest = /^[a-f0-9]{64}$/;
const positive = /^[1-9][0-9]{0,19}$/;
const serviceId = /^[1-9][0-9]{0,31}$/;
const repository = 'brucerry/embedded-linux-diagnostic-hub';

function keys(value, wanted) {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value));
    assert.deepEqual(Object.keys(value).sort(), [...wanted].sort());
}

function requireReference(recorded, observed, name) {
    keys(recorded, ['name', 'bytes', 'sha256']);
    assert.equal(recorded.name, name);
    assert.ok(
        Number.isSafeInteger(observed.bytes) && observed.bytes > 0 && observed.bytes <= 1024 ** 2,
    );
    assert.match(observed.sha256, digest);
    assert.equal(recorded.bytes, observed.bytes);
    assert.equal(
        recorded.sha256,
        observed.sha256,
        'PID1 receipt points to different retained bytes.',
    );
}

/** Only consumes the actual producer shape and already verified retained bytes. These
 * semantic joins cannot authenticate a caller-authored producer, OS state or job assertion.
 */
export function inspectFinalWebPID1Retirement(value, direct, startup, expected, build) {
    keys(value, [
        'schemaVersion',
        'kind',
        'engine',
        'startup',
        'directBrowser',
        'namespaceInit',
        'directObserver',
        'baselinePids',
        'postClosePids',
        'adoptedReaped',
        'releaseAcceptance',
    ]);
    assert.equal(value.schemaVersion, 1);
    assert.equal(value.kind, 'web-linux-pid1-wait-only-retirement/v1');
    assert.ok(engines.includes(expected.engine));
    assert.equal(value.engine, expected.engine);
    assert.equal(value.releaseAcceptance, false);
    requireReference(value.startup, startup, expected.engine + '-startup.json');
    requireReference(value.directBrowser, direct, expected.engine + '-direct-browser.json');
    validateLinuxWebRetirement(direct.value, {
        engine: expected.engine,
        startupSHA256: startup.sha256,
        provisional: true,
    });
    const observed = startup.value.observer;
    assert.equal(startup.value.selectedSource.commit, expected.sourceCommit);
    assert.equal(startup.value.selectedSource.tree, expected.sourceTree);
    assert.equal(startup.value.selectedSource.version, expected.version);
    assert.equal(observed.engineReported, expected.engine);
    assert.equal(
        observed.toolingCommit,
        expected.sourceCommit,
        'PID1 observation tooling differs from the exact same-job checkout.',
    );
    assert.equal(observed.runId, expected.runId);
    assert.equal(observed.runAttempt, expected.runAttempt);
    assert.match(observed.jobId, serviceId);
    if (expected.webObserverJob !== undefined) {
        const job = expected.webObserverJob;
        keys(job, ['repository', 'runId', 'runAttempt', 'jobId', 'jobKey', 'sourceCommit']);
        assert.deepEqual(
            job,
            {
                repository,
                runId: expected.runId,
                runAttempt: expected.runAttempt,
                jobId: observed.jobId,
                jobKey: build.context.jobKey,
                sourceCommit: expected.sourceCommit,
            },
            'PID1 observation does not match the independently selected hosted job.',
        );
    }
    const init = value.namespaceInit;
    keys(init, ['pid', 'startTicks', 'namespaceInode']);
    assert.equal(init.pid, 1);
    assert.match(init.startTicks, positive);
    assert.match(init.namespaceInode, positive);
    const worker = value.directObserver;
    keys(worker, ['pid', 'startTicks', 'exitCode', 'signal']);
    assert.ok(Number.isSafeInteger(worker.pid) && worker.pid > 1);
    assert.match(worker.startTicks, positive);
    assert.equal(worker.exitCode, 0);
    assert.equal(worker.signal, null);
    const browser = direct.value.directBrowser;
    assert.notEqual(browser.pid, worker.pid);
    assert.ok(
        BigInt(init.startTicks) <= BigInt(worker.startTicks) &&
            BigInt(worker.startTicks) <= BigInt(browser.startTicks),
    );
    assert.deepEqual(direct.value.namespaceObserver, {
        pid: worker.pid,
        startTicks: worker.startTicks,
        namespaceInode: init.namespaceInode,
        reaperStartTicks: init.startTicks,
    });
    assert.deepEqual(value.baselinePids, [[1], [1]]);
    assert.deepEqual(value.postClosePids, [[1], [1]]);
    keys(value.adoptedReaped, ['ordinary', 'nonzero', 'signalled']);
    assert.ok(
        Number.isSafeInteger(value.adoptedReaped.ordinary) &&
            value.adoptedReaped.ordinary >= 0 &&
            value.adoptedReaped.ordinary <= 1000000,
    );
    assert.equal(value.adoptedReaped.nonzero, 0);
    assert.equal(value.adoptedReaped.signalled, 0);
    return {
        engine: expected.engine,
        observerJobId: observed.jobId,
        namespaceKey: init.namespaceInode + '/' + init.startTicks,
        releaseAcceptance: false,
    };
}
