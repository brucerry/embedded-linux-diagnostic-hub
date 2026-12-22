import assert from 'node:assert/strict';
import path from 'node:path';
import * as fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { main } from '../produce-web-archive.mjs';
import {
    createOwnedWebCapabilities,
    webChildEnvironments,
} from '../lib/owned-web-capabilities.mjs';
import { ownedGitRequestKind } from '../lib/owned-git-read.mjs';
import { readStableArtifactFile } from '../lib/stable-artifact-file.mjs';
import { createOwnedWebFiles } from '../lib/owned-web-files.mjs';

assert.equal(process.platform, 'linux');
assert.equal(process.arch, 'x64');
assert.equal(process.env.GITHUB_REPOSITORY, 'brucerry/embedded-linux-diagnostic-hub');
assert.equal(process.env.GITHUB_REF, 'refs/heads/ci/v060-web-gateway-fingerprint-custody-20261222');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
const [sha, tree] = process.argv.slice(2);
assert.equal(process.argv.length, 4);
assert.match(sha, /^[a-f0-9]{40}$/);
assert.equal(sha, process.env.GITHUB_SHA);
assert.equal(sha, process.env.GITHUB_WORKFLOW_SHA);
assert.match(tree, /^[a-f0-9]{40}$/);
const runId = process.env.GITHUB_RUN_ID;
const runAttempt = process.env.GITHUB_RUN_ATTEMPT;
const jobKey = process.env.GITHUB_JOB;
assert.match(runId, /^[1-9][0-9]{0,31}$/);
assert.equal(runAttempt, '1');
assert.equal(jobKey, 'archive');
// Independently read public GitHub service metadata for this exact run/attempt.
// No token, redirect, retries or log/artifact access; fail closed on unavailability.
const response = await fetch(
    'https://api.github.com/repos/brucerry/embedded-linux-diagnostic-hub/actions/runs/' +
        runId +
        '/attempts/' +
        runAttempt +
        '/jobs?per_page=100',
    {
        signal: AbortSignal.timeout(12000),
        redirect: 'error',
        headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    },
);
assert.ok(response.ok && response.body);
const reader = response.body.getReader();
const chunks = [];
let received = 0;
try {
    for (;;) {
        const next = await reader.read();
        if (next.done) break;
        received += next.value.byteLength;
        assert.ok(received <= 1024 * 1024);
        chunks.push(next.value);
    }
} finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
}
const service = JSON.parse(Buffer.concat(chunks).toString('utf8'));
assert.equal(service.total_count, 1);
assert.equal(service.jobs.length, 1);
const [job] = service.jobs;
assert.equal(String(job.run_id), runId);
assert.equal(String(job.run_attempt), runAttempt);
assert.equal(job.head_sha, sha);
assert.equal(job.name, jobKey);
assert.equal(job.status, 'in_progress');
assert.ok(Number.isSafeInteger(job.id) && job.id > 0);
const root = await fs.realpath(process.cwd());
assert.equal(root, process.cwd());
const directory = 'validation/current-web-' + runId;
const version = '0.6.0';
const context = {
    scope: 'web',
    version,
    sourceCommit: sha,
    sourceTree: tree,
    runId,
    runAttempt,
    jobKey,
};
const observer = { runId, runAttempt, jobId: String(job.id), toolingCommit: sha };
const selection = 'validation/web-startup-selection.json';
const node = await fs.realpath(process.execPath);
assert.match(process.version, /^v24\./);
const require = createRequire(import.meta.url);
const vite = await fs.realpath(
    path.join(path.dirname(require.resolve('vite/package.json')), 'bin/vite.js'),
);
assert.equal(vite, root + '/node_modules/vite/bin/vite.js');
const git = '/usr/bin/git';
assert.equal(await fs.realpath(git), git);
const filesystem = createOwnedWebFiles(fs);
const gitBytes = (
    await readStableArtifactFile('/usr/bin', 'git', 16 * 1024 ** 2, filesystem.filesystem)
).bytes;
filesystem.owner.assertSettled();
const environment = {
    PATH: path.dirname(node) + ':/usr/bin:/bin',
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    TZ: 'UTC',
};
const profile = webChildEnvironments(environment);
async function run() {
    {
        let builds = 0;
        const cap = createOwnedWebCapabilities(
            {
                gitPath: git,
                gitSHA256: createHash('sha256').update(gitBytes).digest('hex'),
                environment,
            },
            {
                filesystem: fs,
                now: performance.now.bind(performance),
                setTimer: setTimeout,
                clearTimer: clearTimeout,
                launch(file, args, options) {
                    assert.equal(options.cwd, root);
                    assert.equal(options.shell, false);
                    if (file === git) {
                        const batch = ownedGitRequestKind(args) === 'batch';
                        assert.deepEqual(options.stdio, [
                            batch ? 'pipe' : 'ignore',
                            'pipe',
                            'pipe',
                        ]);
                        assert.deepEqual(options.env, profile.git);
                    } else {
                        assert.equal(file, node);
                        assert.equal(++builds, 1);
                        assert.deepEqual(args, [
                            vite,
                            'build',
                            '--config',
                            root + '/vite.config.mts',
                            '--mode',
                            'web',
                            '--outDir',
                            root + '/' + directory + '/site',
                        ]);
                        assert.deepEqual(options.stdio, ['ignore', 'pipe', 'pipe']);
                        assert.deepEqual(options.env, profile.build);
                    }
                    return spawn(file, args, options);
                },
            },
        );
        await main(
            [
                '--scope=web',
                '--version=' + version,
                '--source-commit=' + sha,
                '--source-tree=' + tree,
                '--run-id=' + runId,
                '--run-attempt=' + runAttempt,
                '--job-key=' + jobKey,
                '--output=' + directory,
            ],
            cap,
        );
        cap.assertSettled();
        assert.equal(builds, 1);
        await fs.writeFile(
            selection,
            JSON.stringify({ artifactDirectory: directory, context, observer }) + '\n',
            { flag: 'wx' },
        );
        console.log('BOUND_CURRENT_ARCHIVE_SERVICE_JOB_OBSERVED_NOT_RELEASE_ACCEPTANCE');
    }
}
try {
    await run();
} catch (error) {
    process.exitCode = 1;
    console.error(
        'Current source-bound archive service proof stopped; no retry or forced exit.',
        error instanceof Error ? error.name : 'unknown',
    );
}
