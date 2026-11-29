import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

assert.equal(process.argv.length, 3);
const root = await fs.realpath(process.argv[2]);
const load = (name) => import(pathToFileURL(path.join(root, 'scripts/lib', name)).href);
const [{ createOwnedWebCapabilities }, { observeSourceBridge }, { localSourceProvider }] =
    await Promise.all([
        load('owned-web-capabilities.mjs'),
        load('committed-source-bridge.mjs'),
        load('committed-source-provider.mjs'),
    ]);
const gitPath = await fs.realpath('/usr/bin/git');
const gitSHA256 = createHash('sha256').update(await fs.readFile(gitPath)).digest('hex');
let launches = 0;
const capability = createOwnedWebCapabilities({
    gitPath, gitSHA256,
    environment: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8', TZ: 'UTC' },
}, {
    filesystem: fs,
    setTimer: setTimeout,
    clearTimer: clearTimeout,
    now: () => performance.now(),
    launch(executable, args, options) {
        assert.equal(executable, gitPath);
        assert.equal(options.cwd, root);
        assert.equal(options.shell, false);
        launches++;
        return spawn(executable, args, options);
    },
});
const provider = await localSourceProvider(root, {
    filesystem: capability.filesystem, execute: capability.executeGit, asynchronous: true,
    platform: process.platform, environment: capability.gitEnvironment,
});
const record = await observeSourceBridge({
    sourceCommit: '8078fb5f83b4d87c70e9806b1f90881a5c26da05',
    sourceTree: 'e2b3d22a30a5a20be0c299a337dcf2144c13603d',
}, provider);
capability.assertSettled();
assert.ok(launches > 0 && record.fileCount > 0);
assert.equal(record.qualification, false);
assert.equal(record.releaseAcceptance, false);
