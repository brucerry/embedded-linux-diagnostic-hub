import assert from 'node:assert/strict';
import { archiveFor, canonicalInput } from './shipping-proof.mjs';
import { reviewSubject } from './release-review.mjs';
import { repository } from './shipping-calibration.mjs';
import { webEngines } from './web-same-run-stage.mjs';
import {
    inspectFinalWebStartupInput,
    verifyFinalWebStartupCase,
} from './final-web-startup-producer.mjs';
import { consumeFinalWebStartupEvidence } from './final-web-startup-evidence.mjs';

// Re-open the stock ZIP and the authenticated outer cases. The inner observation
// alone does not prove execution of the selected ZIP or retirement of the browser.
export async function shippingWebProof(expected, read, service) {
    const { version, sourceCommit, sourceTree, runId, runAttempt, scope, artifacts } = expected;
    assert.equal(scope, 'web');
    const context = {
        scope,
        version,
        sourceCommit,
        sourceTree,
        runId,
        runAttempt,
        jobKey: 'build',
    };
    const retained = new Map(),
        cases = [];
    const start = (id) => {
        const item = { id, evidence: [] };
        cases.push(item);
        return item;
    };
    const get = async (item, name, limit) => {
        const path = 'web/' + name;
        const bytes = await read(path, limit);
        item.evidence.push({ path, ...reviewSubject(bytes) });
        retained.set(path, bytes);
        return bytes;
    };
    const item = start('web-archive-source-integrity');
    const selection = canonicalInput(await get(item, 'web-startup-selection.json', 16384));
    const job = canonicalInput(await get(item, 'hosted-job.json', 16384));
    assert.equal(job.repository, repository);
    assert.equal(job.runId, runId);
    assert.equal(job.runAttempt, runAttempt);
    assert.equal(job.head, sourceCommit);
    assert.match(job.id, /^[1-9]\d+$/);
    assert.equal(job.status, 'completed');
    assert.equal(job.conclusion, 'success');
    assert.equal(job.artifact.name, 'shipping-web-build');
    assert.match(job.artifact.digest, /^sha256:[a-f0-9]{64}$/);
    assert.ok(job.name === 'build' || job.name.endsWith(' / build'));
    if (service) assert.deepEqual(job, service.web(job.id));
    const observer = { runId, runAttempt, jobId: job.id, toolingCommit: sourceCommit };
    assert.deepEqual(selection, { artifactDirectory: 'validation/stock-web', context, observer });
    const name = archiveFor('web');
    const input = {
        context,
        observer,
        archiveBytes: await get(item, name, 64 * 1024 ** 2),
        checksumBytes: await get(item, name + '.sha256', 4096),
        buildRecordBytes: await get(item, 'web-build.json', 16 * 1024 ** 2),
    };
    const { record } = inspectFinalWebStartupInput(input);
    assert.deepEqual([record.archive, record.checksum], artifacts);
    const browserVersions = {};
    for (const engine of webEngines) {
        const row = start('web-' + engine);
        const raw = await get(row, engine + '-startup.json', 1024 ** 2);
        const wrapper = canonicalInput(raw);
        assert.equal(wrapper.kind, 'final-web-startup-case');
        browserVersions[engine] = wrapper.observation.observer.browserVersionReported;
        for (const role of ['direct-browser', 'namespace-retirement'])
            await get(row, engine + '-' + role + '.json', 128 * 1024);
    }
    const webObserverJob = {
        repository,
        runId,
        runAttempt,
        jobId: job.id,
        jobKey: 'build',
        sourceCommit,
    };
    const verified = await consumeFinalWebStartupEvidence(
        { scope, cases, browserVersions },
        { ...context, artifacts, webObserverJob },
        async (file, limit) => {
            const bytes = retained.get(file);
            assert.ok(bytes?.length && bytes.length <= limit);
            return canonicalInput(bytes);
        },
        (engine, wrapper) => {
            const result = verifyFinalWebStartupCase(
                retained.get('web/' + engine + '-startup.json'),
                input,
                browserVersions[engine],
                engine,
            );
            assert.equal(result.releaseAcceptance, false);
            return wrapper.observation;
        },
    );
    assert.equal(verified.jobAttribution, 'matched-independent-job-selection');
    assert.deepEqual(verified.observedRetirementEngines, [...webEngines]);
    return { job, cases, browserVersions };
}
