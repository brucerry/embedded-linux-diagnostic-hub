import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { lstat, readFile } from 'node:fs/promises';

assert.equal(process.env.GITHUB_REF, 'refs/heads/ci/v060-gateway-stock-session-reset-20261222');
assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.GITHUB_JOB, 'gateway_build');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(process.version, 'v24.22.0');
assert.match(process.env.GITHUB_RUN_ID, /^[1-9][0-9]{0,31}$/);
const exactMarker = 'HUB_GATEWAY_STOCK_PUBLIC_SESSION_RSS_WORKER_COMPLETE\n';
// One direct child, no signal, timeout retry, detached group or credential transfer.
// CI's outer safety deadline is always a nonpass.
const child = spawn(process.execPath, [
    'scripts/observe-gateway-current-install.mjs', '--private-session-rss-worker',
], { stdio: ['ignore', 'pipe', 'pipe'], shell: false, env: process.env });
const closed = once(child, 'close');
void closed.catch(() => {});
let stdout = '', stderrBytes = 0, stderr = '', failed = false, naturalExit;
let phase = null, progressTail = '', sessionDeadline = null;
const allowedProgress = new Set(["canonical-session-admission","fixture-bind","stock-runtime","ready","pre-public-session","post-public-session","runtime-join","fixture-close","failed-normal-joins"]);
const progressPrefix = 'HUB_GATEWAY_SESSION_PROGRESS=';
child.on('exit', (code, signal) => { naturalExit = [code, signal]; });
child.stdout.on('error', () => { failed = true; });
child.stderr.on('error', () => { failed = true; });
child.stdout.on('data', (value) => {
    if (value.length + stdout.length > 256) failed = true;
    else stdout += value.toString('latin1');
});
child.stderr.on('data', (value) => {
    stderrBytes += value.length;
    if (stderrBytes > 4096) { failed = true; return; }
    const text = value.toString('latin1');
    stderr += text;
    const lines = (progressTail + text).split('\n');
    progressTail = lines.pop();
    for (const line of lines) {
        if (!line.startsWith(progressPrefix)) continue;
        const next = line.slice(progressPrefix.length);
        if (!allowedProgress.has(next)) { failed = true; continue; }
        phase = next;
        process.stderr.write(progressPrefix + phase + '\n');
        if (sessionDeadline === null) {
            sessionDeadline = setTimeout(() => {
                failed = true;
                process.exitCode = 1;
                process.stderr.write('HUB_GATEWAY_SESSION_DEADLINE_HELD=' + phase + '\n');
                // A deadline never kills, exits, retries or retires uncertain child ownership.
            }, 75000);
        }
    }
});
try {
    const pid = child.pid;
    assert.ok(Number.isSafeInteger(pid) && pid > 1);
    assert.deepEqual(await closed, [0, null]);
    assert.deepEqual(naturalExit, [0, null]);
    assert.equal(failed, false);
    assert.equal(progressTail, '');
    assert.ok(stderr.split('\n').filter(Boolean).every((line) =>
        line.startsWith(progressPrefix) && allowedProgress.has(line.slice(progressPrefix.length))));
    assert.equal(phase, 'fixture-close');
    assert.equal(stdout, exactMarker);
    await assert.rejects(lstat('/proc/' + pid), { code: 'ENOENT' });
    const leaf = process.env.RUNNER_TEMP +
        '/diagnostic-hub-gateway-' + process.env.GITHUB_RUN_ID +
        '-attempt-1/validation/gateway-runtime/observations/stock-gateway-public-session-rss.json';
    const metadata = await lstat(leaf);
    assert.ok(metadata.isFile() && !metadata.isSymbolicLink() && metadata.size <= 16384);
    const observation = JSON.parse(await readFile(leaf, 'utf8'));
    assert.equal(observation.schema, 'gateway-stock-session-direct-rss-diagnostic/v1');
    assert.equal(observation.sourceCommit, process.env.GITHUB_SHA);
    assert.equal(observation.releaseAcceptance, false);
    assert.equal(observation.wholeProcessGroup, false);
    assert.equal(observation.realPublicSessionObserved, true);
    assert.deepEqual(observation.checkpoints.map((row) => row.phase),
        ['ready', 'pre-public-session', 'post-public-session']);
    process.stdout.write('HUB_GATEWAY_STOCK_PUBLIC_SESSION_RSS_DIAGNOSTIC_PASSED\n');
} catch {
    process.exitCode = 1;
    const phase = stderr.split('\n').find((line) => [
        'current-job-inputs', 'prepare-installation', 'script-free-npm-ci',
        'installation-census', 'dependency-origin-comparison', 'canonical-public-session-rss',
    ].some((item) => line === 'HUB_GATEWAY_SESSION_WORKER_PHASE=' + item));
    if (phase) process.stderr.write(phase + '\n');
    process.stderr.write('HUB_GATEWAY_STOCK_PUBLIC_SESSION_RSS_DIAGNOSTIC_NONPASS\n');
} finally {
    if (sessionDeadline !== null) clearTimeout(sessionDeadline);
}
