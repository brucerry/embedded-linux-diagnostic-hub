import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { main, mainLocal } from '../../../scripts/produce-web-archive.mjs';
import { createOwnedWebCapabilities, webChildEnvironments } from '../../../scripts/lib/owned-web-capabilities.mjs';
import { selectedWebLaunch } from '../../../scripts/lib/selected-web-launch.mjs';

const [root, commit, tree, gitPath, mode = 'local'] = process.argv.slice(2);
assert.match(commit, /^[0-9a-f]{40}$/);
assert.match(tree, /^[0-9a-f]{40}$/);
const sourceRoot = await fs.realpath(root);
const nodePath = await fs.realpath(process.execPath);
assert.equal(process.version, 'v24.21.0');
const gitSHA256 = createHash('sha256').update(await fs.readFile(gitPath)).digest('hex');
const environment = { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8', TZ: 'UTC' };
assert.ok(['local', 'hosted'].includes(mode));
const output = mode === 'hosted' ? 'validation/hosted-web-record' : 'validation/local-web-hosted-diagnostic';
const outDir = sourceRoot + '/' + output + '/site';
const capability = createOwnedWebCapabilities({ gitPath, gitSHA256, environment }, {
    filesystem: fs,
    launch: selectedWebLaunch({ gitPath, nodePath, sourceRoot, outDir,
        profile: webChildEnvironments(environment) }, spawn),
    setTimer: setTimeout,
    clearTimer: clearTimeout,
    now: () => performance.now(),
});
const common = ['--version=0.6.0', '--source-commit=' + commit,
    '--source-tree=' + tree, '--output=' + output];
if (mode === 'hosted') {
    assert.equal(process.env.GITHUB_ACTIONS, 'true');
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
    assert.ok([
        'refs/heads/review/v060-web-hosted-producer',
        'refs/heads/review/v060-web-same-job-chromium',
        'refs/heads/review/v060-web-same-job-firefox',
        'refs/heads/review/v060-web-one-zip-dual-browser',
        'refs/heads/review/v060-web-cross-os-browsers',
    ].includes(process.env.GITHUB_REF), 'unexpected hosted Web review branch');
    assert.equal(process.env.GITHUB_JOB, 'hosted-web');
    await main(['--scope=web', ...common, '--run-id=' + process.env.GITHUB_RUN_ID,
        '--run-attempt=' + process.env.GITHUB_RUN_ATTEMPT, '--job-key=' + process.env.GITHUB_JOB],
        capability);
} else {
    await mainLocal(['--scope=local-web-diagnostic', ...common,
        '--diagnostic-id=' + createHash('sha256').update(commit + ':' + tree).digest('hex').slice(0, 32)],
        capability);
}
