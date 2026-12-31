import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { repository } from './shipping-job.mjs';
import {
    calibrationName,
    enforcementName,
    hostedTitle,
    checkHostedJob,
} from '../lib/shipping-calibration.mjs';

// Read from fixed API paths, never from a URL in the uploaded observations. The public
// metadata projection excludes both the runner's token and temporary asset links.
function records(run, route, query) {
    assert.match(run, /^[1-9]\d+$/);
    return execFileSync(
        'gh',
        [
            'api',
            '--paginate',
            'repos/' + repository + '/actions/runs/' + run + '/' + route + '?per_page=100',
            '--jq',
            query,
        ],
        { encoding: 'utf8', maxBuffer: 16 * 1024 ** 2, timeout: 180000 },
    )
        .split(/\r?\n/)
        .filter(Boolean)
        .map((row) => JSON.parse(row));
}
export function liveJobs(input) {
    const { runId, runAttempt } = input;
    assert.equal(runAttempt, '1');
    const jobs = records(
        runId,
        'attempts/1/jobs',
        '.jobs[] | {id,runner_name,name,head_sha,run_id,run_attempt,labels,status,conclusion,started_at,completed_at,steps:[.steps[]? | select(.conclusion == "success") | .name]}',
    );
    const artifacts = records(
        runId,
        'artifacts',
        '.artifacts[] | {id,name,digest,workflow_run,expired,size_in_bytes,created_at}',
    );
    return serviceInventory(input, jobs, artifacts);
}
function numeric(n) {
    assert.ok(Number.isSafeInteger(n) && n > 0);
    return String(n);
}
export function serviceInventory(input, jobs, artifacts) {
    const { runId, runAttempt, sourceCommit } = input;
    function asset(name, observed) {
        const matches = artifacts.filter((a) => a.name === name);
        assert.equal(matches.length, 1, 'Missing or ambiguous hosted artifact ' + name);
        const [a] = matches;
        assert.equal(a.expired, false);
        const { workflow_run: run } = a;
        assert.equal(run.repository_id, 1405501450);
        assert.equal(run.head_repository_id, 1405501450);
        assert.equal(run.head_sha, sourceCommit);
        assert.equal(numeric(run.id), runId);
        assert.match(a.digest, /^sha256:[0-9a-f]{64}$/);
        numeric(a.size_in_bytes);
        assert.ok(
            Date.parse(a.created_at) >= Date.parse(observed.started_at) - 1000 &&
                Date.parse(a.created_at) <= Date.parse(observed.completed_at) + 1000,
            'Artifact was not created during the selected job.',
        );
        return {
            id: numeric(a.id),
            name,
            bytes: a.size_in_bytes,
            digest: a.digest,
            created: a.created_at,
        };
    }
    function select(title, step, name, jobId) {
        const matches = jobs.filter(
            (j) =>
                (!jobId || String(j.id) === jobId) &&
                (!title || j.name === title || j.name.endsWith(' / ' + title)),
        );
        assert.equal(matches.length, 1, 'Ambiguous or missing hosted job ' + (title ?? jobId));
        const [j] = matches;
        assert.equal(j.status, 'completed');
        assert.equal(j.conclusion, 'success');
        assert.equal(numeric(j.run_id), runId);
        assert.equal(numeric(j.run_attempt), runAttempt);
        assert.equal(j.head_sha, sourceCommit);
        assert.ok(j.steps.includes(step), 'Required hosted operation did not pass.');
        return {
            repository,
            head: sourceCommit,
            runId,
            runAttempt,
            id: numeric(j.id),
            runner: j.runner_name,
            labels: j.labels,
            name: j.name,
            title: title ?? j.name,
            status: j.status,
            conclusion: j.conclusion,
            started: j.started_at,
            completed: j.completed_at,
            artifact: asset(name, j),
        };
    }
    return {
        read(kind, mode, pair) {
            const job = select(
                hostedTitle(kind, mode, pair),
                'Bind this observation to the hosted runner',
                pair ? calibrationName(kind, mode, pair) : enforcementName(kind, mode),
            );
            checkHostedJob(job, { ...input, kind, mode }, pair, 0);
            return job;
        },
        web(jobId) {
            assert.match(jobId, /^[1-9]\d+$/);
            const job = select(
                undefined,
                'Select the stock Web ZIP from the current hosted job',
                'shipping-web-build',
                jobId,
            );
            assert.ok(job.name === 'build' || job.name.endsWith(' / build'));
            assert.deepEqual(job.labels, ['ubuntu-22.04']);
            return job;
        },
    };
}
