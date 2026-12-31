import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';

export const repository = 'brucerry/embedded-linux-diagnostic-hub';
export async function currentHostedJob(stepName) {
    const {
        GITHUB_REPOSITORY,
        GITHUB_SHA: sourceCommit,
        GITHUB_RUN_ID: runId,
        GITHUB_RUN_ATTEMPT: runAttempt,
        GITHUB_JOB: jobKey,
        RUNNER_NAME,
        RUNNER_ENVIRONMENT,
    } = process.env;
    assert.equal(GITHUB_REPOSITORY, repository);
    assert.equal(RUNNER_ENVIRONMENT, 'github-hosted');
    assert.equal(runAttempt, '1');
    assert.match(runId, /^[1-9]\d+$/);
    assert.match(sourceCommit, /^[0-9a-f]{40}$/);
    assert.ok(RUNNER_NAME && jobKey);
    for (let i = 0; i < 8; i++) {
        const jobs = execFileSync(
            'gh',
            [
                'api',
                '--paginate',
                'repos/' +
                    repository +
                    '/actions/runs/' +
                    runId +
                    '/attempts/' +
                    runAttempt +
                    '/jobs?per_page=100',
                '--jq',
                '.jobs[] | {id,runner_name,head_sha,run_id,run_attempt,status,steps:[.steps[].name]}',
            ],
            { encoding: 'utf8', maxBuffer: 16 * 1024 ** 2 },
        )
            .trim()
            .split(/\r?\n/)
            .filter(Boolean)
            .map((line) => JSON.parse(line));
        const matches = jobs.filter(
            (j) =>
                j.status === 'in_progress' &&
                j.runner_name === RUNNER_NAME &&
                j.head_sha === sourceCommit &&
                String(j.run_id) === runId &&
                String(j.run_attempt) === runAttempt &&
                j.steps.includes(stepName),
        );
        assert.ok(matches.length <= 1);
        if (matches.length === 1) {
            const jobId = String(matches[0].id);
            assert.match(jobId, /^[1-9]\d+$/);
            return { repository, runId, runAttempt, jobId, jobKey, sourceCommit };
        }
        await wait(4000);
    }
    throw Error('Unable to correlate this job with the hosted runner.');
}
