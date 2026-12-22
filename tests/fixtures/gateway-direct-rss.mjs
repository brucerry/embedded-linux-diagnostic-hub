import assert from 'node:assert/strict';
import { readFile, readlink } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';

const phases = Object.freeze(['ready', 'pre-public-session', 'post-public-session']);
export function decodeGatewayProcStat(text, pid) {
    assert.ok(text.length > 0 && text.length < 16384 && text.startsWith(pid + ' ('));
    const end = text.lastIndexOf(') ');
    assert.ok(end > 0);
    const fields = text
        .slice(end + 2)
        .trim()
        .split(/ +/);
    assert.ok(fields.length >= 22 && /^[RSDTtIP]$/.test(fields[0]));
    assert.match(fields[1], /^[1-9][0-9]*$/);
    assert.match(fields[19], /^[1-9][0-9]*$/);
    const parent = Number(fields[1]);
    assert.ok(Number.isSafeInteger(parent));
    return { parent, start: fields[19] };
}

export function decodeGatewayProcStatus(text, pid, uid) {
    assert.ok(text.length > 0 && text.length < 32768);
    const field = (key) => {
        const rows = text.split('\n').filter((line) => line.startsWith(key + ':'));
        assert.equal(rows.length, 1);
        return rows[0]
            .slice(key.length + 1)
            .trim()
            .split(/\s+/);
    };
    assert.deepEqual(field('Pid'), [String(pid)]);
    assert.deepEqual(field('Uid'), Array(4).fill(String(uid)));
    const rss = field('VmRSS');
    assert.equal(rss.length, 2);
    assert.equal(rss[1], 'kB');
    assert.match(rss[0], /^[1-9][0-9]*$/);
    const bytes = Number(rss[0]) * 1024;
    assert.ok(Number.isSafeInteger(bytes) && bytes <= 128 * 1024 ** 3);
    return bytes;
}

// Fixed Linux /proc reader; does not signal, attach to or instrument the child.
export function createGatewayDirectRssProbe({
    installRoot,
    nodePath,
    sourceCommit,
    archiveSHA256,
}) {
    assert.equal(process.platform, 'linux');
    assert.match(sourceCommit, /^[a-f0-9]{40}$/);
    assert.match(archiveSHA256, /^[a-f0-9]{64}$/);
    const uid = process.getuid();
    assert.ok(uid > 0);
    const launchedAt = performance.now();
    const entry = installRoot + '/dist-gateway/main.cjs';
    let identity,
        inFlight = false,
        used = false;
    const samples = [];
    const probe = async (phase, child) => {
        assert.equal(used || inFlight, false);
        inFlight = true;
        try {
            assert.equal(phase, phases[samples.length]);
            const pid = child.pid;
            assert.ok(Number.isSafeInteger(pid) && pid > 1);
            assert.equal(child.exitCode, null);
            assert.equal(child.signalCode, null);
            assert.equal(child.spawnfile, nodePath);
            assert.deepEqual(child.spawnargs, [nodePath, entry]);
            const proc = '/proc/' + pid;
            const before = decodeGatewayProcStat(await readFile(proc + '/stat', 'utf8'), pid);
            assert.equal(before.parent, process.pid);
            assert.equal(await readlink(proc + '/exe'), nodePath);
            assert.equal(await readlink(proc + '/cwd'), installRoot);
            assert.equal(await readFile(proc + '/cmdline', 'utf8'), nodePath + '\0' + entry + '\0');
            const bytes = decodeGatewayProcStatus(
                await readFile(proc + '/status', 'utf8'),
                pid,
                uid,
            );
            assert.deepEqual(
                decodeGatewayProcStat(await readFile(proc + '/stat', 'utf8'), pid),
                before,
            );
            const lifetime = { pid, start: before.start };
            if (identity) assert.deepEqual(lifetime, identity);
            else identity = lifetime;
            const elapsedMs = Math.ceil(performance.now() - launchedAt);
            assert.ok(elapsedMs >= (samples.at(-1)?.elapsedMs ?? 0) && elapsedMs <= 60000);
            samples.push(Object.freeze({ phase, rssBytes: bytes, elapsedMs }));
        } finally {
            inFlight = false;
        }
    };
    return Object.freeze({
        probe,
        complete(runtime, fixture) {
            assert.equal(used || inFlight, false);
            used = true;
            assert.deepEqual(
                samples.map((row) => row.phase),
                phases,
            );
            assert.deepEqual(
                runtime.receipt.checks.map((row) => row.status),
                [200, 401, 403],
            );
            const session = runtime.receipt.publicSession;
            assert.equal(session.kind, 'shipping-gateway-public-session-observation/v1');
            assert.ok(Number.isSafeInteger(session.probeRows) && session.probeRows >= 2);
            assert.match(session.expectedProbeProjectionSHA256, /^[a-f0-9]{64}$/);
            assert.equal(
                session.observedProbeProjectionSHA256,
                session.expectedProbeProjectionSHA256,
            );
            assert.ok(session.disconnected && session.sessionGone && session.requestOwnersRetired);
            assert.equal(session.activeSessionsAfter, 0);
            assert.equal(fixture.kind, 'shipping-gateway-owned-ssh-fixture/v1');
            assert.equal(fixture.knownFixtureResourcesRetired, true);
            assert.equal(fixture.counts.passwordAccepted, 1);
            assert.ok(fixture.counts.execs >= 2);
            assert.equal(runtime.receipt.directChildClosed, true);
            assert.equal(runtime.receipt.normalSignalRequests, 1);
            assert.match(runtime.observation.sha256, /^[a-f0-9]{64}$/);
            assert.equal(runtime.receipt.observationSHA256, runtime.observation.sha256);
            return {
                schema: 'gateway-stock-session-direct-rss-diagnostic/v1',
                sourceCommit,
                archiveSHA256,
                installationObservationSHA256: runtime.observation.sha256,
                resourceScope: 'stock-gateway-direct-child-unforced',
                wholeProcessGroup: false,
                realPublicSessionObserved: true,
                probeRows: session.probeRows,
                probeProjectionSHA256: session.observedProbeProjectionSHA256,
                ssh2InternalRetirement: null,
                releaseAcceptance: false,
                checkpoints: samples.slice(),
            };
        },
    });
}
