import assert from 'node:assert/strict';
import path from 'node:path';
import * as fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mainLocal } from '../produce-web-archive.mjs';
import {
    createOwnedWebCapabilities,
    webChildEnvironments,
} from '../lib/owned-web-capabilities.mjs';
import { ownedGitRequestKind } from '../lib/owned-git-read.mjs';
import { readStableArtifactFile } from '../lib/stable-artifact-file.mjs';
import { createOwnedWebFiles } from '../lib/owned-web-files.mjs';
import {
    readLocalWebStartupInput,
    produceLocalWebStartupCase,
    verifyLocalWebStartupCase,
} from '../lib/final-web-startup-producer.mjs';
import { chromium, firefox, webkit } from 'playwright';

assert.equal(process.platform, 'linux');
assert.equal(process.arch, 'x64');
assert.equal(process.env.GITHUB_REPOSITORY, 'brucerry/embedded-linux-diagnostic-hub');
assert.equal(process.env.GITHUB_REF, 'refs/heads/ci/v060-current-web-archive-20261222');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
const [mode, sha, tree, diagnosticId] = process.argv.slice(2);
assert.ok(['build', 'observe'].includes(mode));
assert.match(sha, /^[a-f0-9]{40}$/);
assert.equal(sha, process.env.GITHUB_SHA);
assert.match(tree, /^[a-f0-9]{40}$/);
assert.match(diagnosticId, /^[a-f0-9]{32}$/);
const root = await fs.realpath(process.cwd());
assert.equal(root, process.cwd());
const directory = 'validation/local-web-' + diagnosticId;
const version = '0.6.0';
const context = {
    scope: 'local-web-diagnostic',
    version,
    sourceCommit: sha,
    sourceTree: tree,
    diagnosticId,
};
const observer = { diagnosticId, toolingCommit: sha };
const selection = 'validation/local-web-startup-selection.json';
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
    if (mode === 'build') {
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
        await mainLocal(
            [
                '--scope=local-web-diagnostic',
                '--version=' + version,
                '--source-commit=' + sha,
                '--source-tree=' + tree,
                '--diagnostic-id=' + diagnosticId,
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
        console.log('BOUND_LOCAL_ARCHIVE_OBSERVED_NOT_RELEASE_ACCEPTANCE');
    } else {
        const loaded = await readLocalWebStartupInput(root, selection, filesystem.filesystem);
        filesystem.owner.assertSettled();
        assert.deepEqual(loaded.input.context, context);
        assert.deepEqual(loaded.input.observer, observer);
        for (const [engine, type] of Object.entries({ chromium, firefox, webkit })) {
            const browser = await type.launch(
                engine === 'chromium' ? { chromiumSandbox: true } : {},
            );
            const browserVersion = browser.version();
            let disconnected = false,
                contextClosed = false;
            browser.once('disconnected', () => {
                disconnected = true;
            });
            const isolated = await browser.newContext();
            isolated.once('close', () => {
                contextClosed = true;
            });
            let result;
            try {
                const page = await isolated.newPage();
                result = await produceLocalWebStartupCase(loaded.input, page, undefined, engine);
                const checked = verifyLocalWebStartupCase(
                    result.bytes,
                    loaded.input,
                    browserVersion,
                    engine,
                );
                assert.equal(checked.releaseAcceptance, false);
                assert.equal(checked.status, 'local-artifact-bound-startup-only');
                assert.ok(page.isClosed());
            } finally {
                await isolated.close();
                await browser.close();
            }
            assert.ok(contextClosed && disconnected && !browser.isConnected());
            assert.ok(result);
            await fs.writeFile(directory + '/' + engine + '-startup.json', result.bytes, {
                flag: 'wx',
            });
            console.log('BOUND_LOCAL_ARCHIVE_BROWSER_STARTUP_OBSERVED', engine);
        }
    }
}
try {
    await run();
} catch (error) {
    process.exitCode = 1;
    console.error(
        'Current source-bound archive diagnostic stopped; no retry or forced exit.',
        error instanceof Error ? error.name : 'unknown',
    );
}
