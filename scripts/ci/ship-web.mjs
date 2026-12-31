// Same checkout and job produce the exact ZIP, selection and startup observations.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { createOwnedWebCapabilities } from '../lib/owned-web-capabilities.mjs';
import { main } from '../produce-web-archive.mjs';
import { validateWebArchiveBuildRecord } from '../lib/web-archive-producer.mjs';
import { runHeldWebProducer } from '../lib/owned-web-build.mjs';
import { currentHostedJob } from './shipping-job.mjs';

const directory = 'validation/stock-web';
const {
    GITHUB_SHA: sourceCommit,
    GITHUB_RUN_ID: runId,
    GITHUB_RUN_ATTEMPT: runAttempt,
    GITHUB_JOB: jobKey,
} = process.env;
const version = '0.6.0';
async function execute() {
    assert.equal(process.platform, 'linux');
    assert.equal(runAttempt, '1');
    const gitPath = await fs.realpath('/usr/bin/git');
    const gitSHA256 = createHash('sha256')
        .update(await fs.readFile(gitPath))
        .digest('hex');
    const environment = {
        LANG: 'C.UTF-8',
        LC_ALL: 'C.UTF-8',
        TZ: 'UTC',
        PATH: path.dirname(process.execPath) + ':/usr/bin:/bin',
    };
    const ports = {
        filesystem: fs,
        launch: spawn,
        setTimer: setTimeout,
        clearTimer: clearTimeout,
        now: () => performance.now(),
    };
    const cap = createOwnedWebCapabilities({ gitPath, gitSHA256, environment }, ports);
    const rev = (name) =>
        execFileSync(gitPath, ['rev-parse', '--verify', name], {
            env: cap.gitEnvironment,
            encoding: 'utf8',
        }).trim();
    assert.equal(rev('HEAD'), sourceCommit);
    const sourceTree = rev('HEAD^{tree}');
    const context = { scope: 'web', version, sourceCommit, sourceTree, runId, runAttempt, jobKey };
    if (process.argv[2] === 'build') {
        await fs.mkdir('validation', { recursive: true });
        await main(
            [
                '--scope=web',
                '--version=' + version,
                '--source-commit=' + sourceCommit,
                '--source-tree=' + sourceTree,
                '--run-id=' + runId,
                '--run-attempt=' + runAttempt,
                '--job-key=' + jobKey,
                '--output=' + directory,
            ],
            cap,
        );
        cap.assertSettled();
    } else {
        assert.equal(process.argv[2], 'select');
        const record = JSON.parse(await fs.readFile(directory + '/web-build.json', 'utf8'));
        validateWebArchiveBuildRecord(record, context);
        const { jobId } = await currentHostedJob(
            'Select the stock Web ZIP from the current hosted job',
        );
        const observer = { runId, runAttempt, jobId, toolingCommit: sourceCommit };
        await fs.writeFile(
            directory + '/web-startup-selection.json',
            JSON.stringify({ artifactDirectory: directory, context, observer }) + '\n',
            { flag: 'wx' },
        );
    }
}
await runHeldWebProducer(
    async () => {
        try {
            await execute();
        } catch (error) {
            console.error(error.name, String(error.message).slice(0, 256));
            throw error;
        }
    },
    {
        setExitCode: (code) => {
            process.exitCode = code;
        },
        report: (message) => console.error(message),
    },
);
