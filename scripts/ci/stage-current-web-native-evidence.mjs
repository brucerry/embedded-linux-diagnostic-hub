/** Same-run collection only. Does not touch release/, a tag, a draft or qualification names. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { GITHUB_METADATA_BYTES } from '../lib/github-metadata-json.mjs';
import { readFinalWebStartupInput } from '../lib/final-web-startup-producer.mjs';
import { createOwnedWebFiles } from '../lib/owned-web-files.mjs';
import { readStableArtifactFile } from '../lib/stable-artifact-file.mjs';
import {
    assembleSameRunWebStage,
    WEB_JOB_REPOSITORY,
    webEngines,
} from '../lib/web-same-run-stage.mjs';

let phase = 'preflight';
const started = performance.now();
const mark = (next) => {
    phase = next;
};

async function readPublicJob(id) {
    assert.match(id, /^[1-9][0-9]{0,31}$/);
    mark('service-transport');
    const response = await fetch(
        'https://api.github.com/repos/' + WEB_JOB_REPOSITORY + '/actions/jobs/' + id,
        {
            method: 'GET',
            redirect: 'error',
            signal: AbortSignal.timeout(10000),
            headers: {
                Accept: 'application/vnd.github+json',
                'X-GitHub-Api-Version': '2022-11-28',
                'User-Agent': 'Diagnostic-Hub-same-run-web-evidence',
            },
        },
    );
    if (response.status !== 200) {
        mark(
            response.status === 403
                ? 'service-http-403'
                : response.status === 404
                  ? 'service-http-404'
                  : response.status === 429
                    ? 'service-http-429'
                    : 'service-http-other',
        );
        assert.equal(response.status, 200);
    }
    mark('service-body');
    assert.ok(response.body);
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
        length += chunk.length;
        assert.ok(length <= GITHUB_METADATA_BYTES);
        chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
}

async function main() {
    assert.equal(process.argv.length, 2);
    assert.equal(process.platform, 'linux');
    assert.equal(process.arch, 'x64');
    assert.equal(process.env.GITHUB_REPOSITORY, WEB_JOB_REPOSITORY);
    assert.equal(process.env.GITHUB_EVENT_NAME, 'push');
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
    assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
    const root = await fs.realpath(process.cwd());
    assert.equal(root, process.cwd());
    assert.equal(root, process.env.GITHUB_WORKSPACE);
    const git = (selector) =>
        execFileSync('/usr/bin/git', ['rev-parse', selector], {
            cwd: root,
            encoding: 'utf8',
            timeout: 2000,
            env: {
                PATH: '/usr/bin:/bin',
                LANG: 'C.UTF-8',
                LC_ALL: 'C.UTF-8',
                GIT_CONFIG_NOSYSTEM: '1',
                GIT_CONFIG_GLOBAL: '/dev/null',
            },
        }).trim();
    mark('checkout-git');
    const sourceCommit = git('HEAD'),
        sourceTree = git('HEAD^{tree}');
    assert.equal(sourceCommit, process.env.GITHUB_SHA);
    assert.equal(sourceCommit, process.env.GITHUB_WORKFLOW_SHA);
    const { filesystem, owner } = createOwnedWebFiles(fs);
    mark('archive-selection-read-and-integrity');
    const { input } = await readFinalWebStartupInput(
        root,
        'validation/web-startup-selection.json',
        filesystem,
    );
    const browser = new Map();
    for (const engine of webEngines)
        for (const role of ['startup', 'direct-browser', 'namespace-retirement']) {
            mark('read-' + engine + '-' + role);
            const name = engine + '-' + role + '.json';
            const maximum = role === 'startup' ? 1024 ** 2 : 128 * 1024;
            browser.set(
                name,
                (await readStableArtifactFile(root, 'validation/' + name, maximum, filesystem))
                    .bytes,
            );
        }
    mark('input-custody');
    owner.assertSettled();
    const service = await readPublicJob(input.observer.jobId);
    const assembled = await assembleSameRunWebStage(
        input,
        browser,
        service,
        {
            repository: WEB_JOB_REPOSITORY,
            sourceCommit,
            sourceTree,
            runId: process.env.GITHUB_RUN_ID,
            runAttempt: process.env.GITHUB_RUN_ATTEMPT,
            jobKey: process.env.GITHUB_JOB,
            jobId: input.observer.jobId,
        },
        mark,
    );
    mark('create-stage');
    const out = root + '/validation/web-native-staged';
    await filesystem.mkdir(out);
    assert.equal(await filesystem.realpath(out), out);
    for (const name of ['release', 'service', 'web']) await filesystem.mkdir(out + '/' + name);
    for (const [relative, bytes] of assembled.files) {
        mark('write-stage');
        await filesystem.writeFile(out + '/' + relative, bytes, { flag: 'wx' });
        mark('readback-stage');
        const reopened = await readStableArtifactFile(out, relative, bytes.length, filesystem);
        assert.ok(reopened.bytes.equals(bytes), 'Staged bytes changed after exclusive write.');
    }
    owner.assertSettled();
    mark('write-and-readback-manifest');
    const manifest = Buffer.from(JSON.stringify(assembled.manifest) + '\n');
    await filesystem.writeFile(out + '/same-run-web-native-evidence.json', manifest, {
        flag: 'wx',
    });
    const retained = await readStableArtifactFile(
        out,
        'same-run-web-native-evidence.json',
        128 * 1024,
        filesystem,
    );
    assert.ok(retained.bytes.equals(manifest));
    owner.assertSettled();
    console.log('SAME_RUN_CANONICAL_WEB_NATIVE_EVIDENCE_STAGED_UNQUALIFIED');
}

try {
    await main();
} catch {
    process.exitCode = 1;
    console.error(
        'WEB_NATIVE_STAGE_PHASE=' + phase,
        'WEB_NATIVE_STAGE_ELAPSED_MS=' + Math.floor(performance.now() - started),
    );
    console.error(
        'Same-run Web evidence staging stopped; no qualification, publication, retry or cleanup.',
    );
}
