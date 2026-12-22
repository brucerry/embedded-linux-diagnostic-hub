import { knownGatewayPtyProgress } from './lib/gateway-pty-closure-phases.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { lstat, readFile } from 'node:fs/promises';

assert.equal(process.env.GITHUB_REF, 'refs/heads/ci/v060-gateway-stock-pty-order-20261223');
assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.GITHUB_JOB, 'gateway_build');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(process.version, 'v24.22.0');
assert.match(process.env.GITHUB_RUN_ID, /^[1-9][0-9]{0,31}$/);
const exactMarker = 'HUB_GATEWAY_STOCK_CLOCK_CLOSE_WORKER_COMPLETE\n';
// One direct child, no signal, timeout retry, detached group or credential transfer.
// CI's outer safety deadline is always a nonpass.
const child = spawn(
    process.execPath,
    ['scripts/observe-gateway-current-install.mjs', '--private-clock-close-worker'],
    { stdio: ['ignore', 'pipe', 'pipe'], shell: false, env: process.env },
);
const closed = once(child, 'close');
void closed.catch(() => {});
let stdout = '',
    stderrBytes = 0,
    remaining = '',
    markers = new Set(),
    stderr = '',
    failed = false,
    naturalExit;
child.on('exit', (code, signal) => {
    naturalExit = [code, signal];
});
child.stdout.on('error', () => {
    failed = true;
});
child.stderr.on('error', () => {
    failed = true;
});
child.stdout.on('data', (value) => {
    if (value.length + stdout.length > 256) failed = true;
    else stdout += value.toString('latin1');
});
child.stderr.on('data', (value) => {
    if (remaining.length + value.length > 4096) {
        failed = true;
        return;
    }
    remaining += value.toString('latin1');
    for (;;) {
        const newline = remaining.indexOf('\n');
        if (newline < 0) break;
        const line = remaining.slice(0, newline);
        remaining = remaining.slice(newline + 1);
        if (knownGatewayPtyProgress(line) && !markers.has(line)) {
            markers.add(line);
            process.stdout.write(line + '\n');
        } else {
            stderrBytes += line.length + 1;
            if (stderrBytes <= 1024) stderr += line + '\n';
        }
    }
});
try {
    const pid = child.pid;
    assert.ok(Number.isSafeInteger(pid) && pid > 1);
    assert.deepEqual(await closed, [0, null]);
    assert.deepEqual(naturalExit, [0, null]);
    assert.equal(failed, false);
    assert.equal(stderrBytes + remaining.length, 0);
    assert.equal(stdout, exactMarker);
    await assert.rejects(lstat('/proc/' + pid), { code: 'ENOENT' });
    const leaf =
        process.env.RUNNER_TEMP +
        '/diagnostic-hub-gateway-' +
        process.env.GITHUB_RUN_ID +
        '-attempt-1/validation/gateway-runtime/observations/stock-gateway-public-session-rss.json';
    const metadata = await lstat(leaf);
    assert.ok(metadata.isFile() && !metadata.isSymbolicLink() && metadata.size <= 16384);
    const observation = JSON.parse(await readFile(leaf, 'utf8'));
    assert.equal(observation.schema, 'gateway-stock-session-direct-rss-diagnostic/v1');
    assert.equal(observation.sourceCommit, process.env.GITHUB_SHA);
    assert.equal(observation.releaseAcceptance, false);
    assert.equal(observation.actualConcurrentClockUnsupported, true);
    assert.equal(observation.peerExecs, 42);
    assert.equal(observation.terminalPtyRequests, 1);
    assert.equal(observation.terminalShells, 1);
    assert.equal(observation.terminalRetired, true);
    assert.deepEqual(observation.terminalProof, {
        liveOutputBeforeEof: true,
        terminalHttpEof: true,
        ownedRequestClosed: true,
    });
    assert.equal(observation.wholeProcessGroup, false);
    assert.equal(observation.realPublicSessionObserved, true);
    assert.deepEqual(
        observation.checkpoints.map((row) => row.phase),
        ['ready', 'pre-public-session', 'post-public-session'],
    );
    process.stdout.write('HUB_GATEWAY_STOCK_CLOCK_CLOSE_DIAGNOSTIC_PASSED\n');
} catch {
    process.exitCode = 1;
    const phase = stderr
        .split('\n')
        .find((line) =>
            [
                'current-job-inputs',
                'prepare-installation',
                'script-free-npm-ci',
                'installation-census',
                'dependency-origin-comparison',
                'canonical-public-session-rss',
                'clock-peer-fixture-bind',
                'clock-peer-stock-runtime',
                'clock-peer-ready',
                'clock-peer-pre-public-session',
                'clock-peer-post-public-session',
                'clock-peer-runtime-join',
                'clock-peer-fixture-close',
                'clock-peer-fixture-verify',
                'clock-peer-failed-normal-joins',
            ].some((item) => line === 'HUB_GATEWAY_CLOCK_CLOSE_PHASE=' + item),
        );
    if (phase) process.stderr.write(phase + '\n');
    process.stderr.write('HUB_GATEWAY_STOCK_CLOCK_CLOSE_DIAGNOSTIC_NONPASS\n');
}
