import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { mainLocal } from '../../../scripts/produce-web-archive.mjs';
import { createOwnedWebCapabilities, webChildEnvironments } from '../../../scripts/lib/owned-web-capabilities.mjs';
import { selectedWebLaunch } from '../../../scripts/lib/selected-web-launch.mjs';

const [root, commit, tree, gitPath] = process.argv.slice(2);
assert.match(commit, /^[0-9a-f]{40}$/);
assert.match(tree, /^[0-9a-f]{40}$/);
const sourceRoot = await fs.realpath(root);
const nodePath = await fs.realpath(process.execPath);
assert.equal(process.version, 'v24.21.0');
const gitSHA256 = createHash('sha256').update(await fs.readFile(gitPath)).digest('hex');
const environment = { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8', TZ: 'UTC' };
const output = 'validation/local-web-hosted-diagnostic';
const outDir = sourceRoot + '/' + output + '/site';
const capability = createOwnedWebCapabilities({ gitPath, gitSHA256, environment }, {
    filesystem: fs,
    launch: selectedWebLaunch({ gitPath, nodePath, sourceRoot, outDir,
        profile: webChildEnvironments(environment) }, spawn),
    setTimer: setTimeout,
    clearTimer: clearTimeout,
    now: () => performance.now(),
});
await mainLocal(['--scope=local-web-diagnostic', '--version=0.6.0',
    '--source-commit=' + commit, '--source-tree=' + tree,
    '--diagnostic-id=' + createHash('sha256').update(commit + ':' + tree).digest('hex').slice(0, 32),
    '--output=' + output], capability);
