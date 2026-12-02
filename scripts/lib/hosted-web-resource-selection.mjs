import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {inspectFinalWebStartupInput} from './final-web-startup-producer.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const numeric = /^[1-9][0-9]{0,31}$/;
const git = /^[0-9a-f]{40}$/;
const hex = /^[0-9a-f]{64}$/;

/** Same-job preparation only. This never admits a browser executable or grants publication. */
export function selectHostedWebResourceInput({environment, checkout, raw, archivePin}) {
    assert.equal(environment.RUNNER_ENVIRONMENT, 'github-hosted');
    assert.equal(environment.GITHUB_REPOSITORY, 'brucerry/embedded-linux-diagnostic-hub');
    assert.equal(environment.GITHUB_EVENT_NAME, 'push');
    assert.equal(environment.GITHUB_REF, 'refs/heads/review/v060-web-hosted-producer');
    assert.equal(environment.GITHUB_RUN_ATTEMPT, '1');
    for (const value of [environment.GITHUB_RUN_ID, environment.HUB_CHECK_RUN_ID])
        assert.ok(typeof value === 'string' && numeric.test(value), 'Missing platform run/check-run identity.');
    assert.equal(environment.GITHUB_WORKFLOW_SHA, checkout.commit);
    assert.equal(environment.GITHUB_SHA, checkout.commit);
    assert.ok(git.test(checkout.commit) && git.test(checkout.tree));
    assert.equal(checkout.version, '0.6.0');
    assert.ok(/^[A-Za-z_][A-Za-z0-9_-]{0,62}$/.test(environment.GITHUB_JOB));
    assert.deepEqual(Object.keys(archivePin).sort(), ['bytes','name','sha256']);
    assert.equal(archivePin.name, 'Diagnostic-Hub-Web-0.6.0.zip');
    assert.ok(Number.isSafeInteger(archivePin.bytes) && archivePin.bytes > 0 && hex.test(archivePin.sha256));
    const context = {
        scope:'web', version:checkout.version, sourceCommit:checkout.commit, sourceTree:checkout.tree,
        runId:environment.GITHUB_RUN_ID, runAttempt:environment.GITHUB_RUN_ATTEMPT, jobKey:environment.GITHUB_JOB,
    };
    const observer = {
        runId:context.runId, runAttempt:context.runAttempt, jobId:environment.HUB_CHECK_RUN_ID,
        toolingCommit:checkout.commit,
    };
    const input = {...raw, context, observer};
    inspectFinalWebStartupInput(input);
    assert.equal(raw.archiveBytes.length,archivePin.bytes);
    assert.equal(sha(raw.archiveBytes),archivePin.sha256,'Web ZIP differs from independent private baseline.');
    const record = {
        schemaVersion:1, kind:'hosted-web-resource-input-preflight',
        context, observer, archive:{...archivePin}, checksumSHA256:sha(raw.checksumBytes),
        buildRecordSHA256:sha(raw.buildRecordBytes),
        browserExecutableAdmitted:false, resourceMeasured:false, releaseAcceptance:false,
    };
    return {input,record};
}
