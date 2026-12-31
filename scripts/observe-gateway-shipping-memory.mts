import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import { createServer, type AddressInfo } from 'node:net';
import { release } from 'node:os';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { gunzipSync } from 'node:zlib';
import { createNativeShippingGatewayTargetFactory } from '../tests/fixtures/shipping-gateway-ssh-native.mts';
import { prepareFinalGatewaySession } from './lib/final-gateway-session.mjs';
import {
    GATEWAY_PAYLOAD_FILES,
    GATEWAY_SOURCE_FILES,
    validatePreparedGatewayLock,
} from './lib/gateway-lock-plan.mjs';
import { openGatewayRuntimeSamples } from './lib/gateway-runtime-samples.mjs';
import { inspectOwnedGatewayTar } from './lib/gateway-tar.mjs';
import { readStableArtifactFile } from './lib/stable-artifact-file.mjs';
import { observeStagedSoak } from './lib/staged-soak-window.mjs';
import { PRODUCT_SOAK_TIMING } from './lib/product-soak-contract.mjs';

const limit = 2 * 1024 ** 2;
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const checkout = path.resolve(import.meta.dirname, '..');
const entry = 'dist-gateway/main.cjs';
const expectedName = 'Diagnostic-Hub-Gateway-0.6.0.tar.gz';

function git(...args: string[]) {
    return execFileSync('git', args, { cwd: checkout, maxBuffer: limit });
}

async function admit(archive: string, expectedSHA256: string, root: string, sourceCommit: string) {
    assert.match(sourceCommit, /^[a-f0-9]{40}$/);
    assert.match(expectedSHA256, /^[a-f0-9]{64}$/);
    assert.equal(path.basename(archive), expectedName);
    assert.equal(git('rev-parse', sourceCommit).toString().trim(), sourceCommit);
    const sourceTree = git('rev-parse', sourceCommit + '^{tree}')
        .toString()
        .trim();
    const { bytes } = await readStableArtifactFile(path.dirname(archive), expectedName, limit, fs);
    assert.equal(
        hash(bytes),
        expectedSHA256,
        'Gateway archive differs from the independent selection.',
    );
    const files = new Map<string, Buffer>();
    for (const filename of GATEWAY_PAYLOAD_FILES) {
        const { bytes } = await readStableArtifactFile(root, filename, limit, fs);
        files.set(filename, bytes);
    }
    inspectOwnedGatewayTar(gunzipSync(bytes, { maxOutputLength: limit }), files);
    for (const filename of GATEWAY_SOURCE_FILES) {
        if (!filename.startsWith('package'))
            assert.deepEqual(files.get(filename), git('show', sourceCommit + ':' + filename));
    }
    const parse = (bytes: Buffer) => JSON.parse(bytes.toString('utf8'));
    const manifest = parse(files.get('package.json')!);
    assert.equal(manifest.version, '0.6.0');
    validatePreparedGatewayLock(
        parse(files.get('package-lock.json')!),
        manifest,
        parse(git('show', sourceCommit + ':package-lock.json')),
    );
    return {
        sourceCommit,
        sourceTree,
        archive: { name: expectedName, bytes: bytes.length, sha256: expectedSHA256 },
        entrySHA256: hash(files.get(entry)!),
    };
}

async function unusedLoopbackPort() {
    const bind = createServer();
    const listening = once(bind, 'listening', { signal: AbortSignal.timeout(5000) });
    bind.listen(0, '127.0.0.1');
    await listening;
    const { port } = bind.address() as AddressInfo;
    await new Promise<void>((resolve, reject) =>
        bind.close((error) => (error ? reject(error) : resolve())),
    );
    return port;
}

async function main() {
    const [archiveArg, expectedSHA256, rootArg, sourceCommit, mode, output, cyclesArg] =
        process.argv.slice(2);
    assert.ok(
        process.argv.length === 8 ||
            (process.argv.length === 9 &&
                (cyclesArg === '--soak' || /^--cycles=[2-6]$/.test(cyclesArg))),
        'Pass archive, expected SHA256, install root, archive source commit, normal|forced, an unused output path and optionally --soak or --cycles=2 through --cycles=6.',
    );
    const soak = cyclesArg === '--soak';
    const cycleCount = cyclesArg === undefined || soak ? 1 : Number(cyclesArg.at(-1));
    assert.ok(mode === 'normal' || mode === 'forced');
    const root = path.resolve(rootArg);
    const archive = path.resolve(archiveArg);
    const timelinePath = path.resolve(output + '.cycles.jsonl');
    const admitted = await admit(archive, expectedSHA256, root, sourceCommit);
    const executable = await fs.realpath(process.execPath);
    const nodeHash = createHash('sha256');
    for await (const chunk of createReadStream(executable)) nodeHash.update(chunk);
    const executableSHA256 = nodeHash.digest('hex');
    const load = createRequire(path.join(root, entry));
    assert.equal(load.resolve('ssh2'), path.join(root, 'node_modules/ssh2/lib/index.js'));
    const createTarget = createNativeShippingGatewayTargetFactory(load('ssh2'), true);
    let target = createTarget();
    const port = await unusedLoopbackPort();
    const token = randomBytes(32).toString('hex');
    let sampler: Awaited<ReturnType<typeof openGatewayRuntimeSamples>> | undefined;
    let child: ReturnType<typeof spawn> | undefined;
    let childClose: Promise<unknown[]> | undefined;
    let closeRequested = false;
    let workload: ReturnType<ReturnType<typeof prepareFinalGatewaySession>['start']> | undefined;
    let firstFailure: unknown;
    const timeline = soak ? await fs.open(timelinePath, 'wx', 0o600) : undefined;
    try {
        const { host, port: targetPort, fingerprint } = await target.start();
        child = spawn(executable, ['--inspect=127.0.0.1:0', path.join(root, entry)], {
            cwd: root,
            env: {
                PATH: path.dirname(executable) + ':/usr/bin:/bin',
                LANG: 'C.UTF-8',
                LC_ALL: 'C.UTF-8',
                TZ: 'UTC',
                NODE_ENV: 'production',
                HUB_GATEWAY_HOST: '127.0.0.1',
                HUB_GATEWAY_PORT: String(port),
                HUB_ALLOWED_ORIGINS: 'http://127.0.0.1',
                HUB_GATEWAY_TOKEN: token,
                HUB_TARGETS_JSON: JSON.stringify([{ host, port: targetPort, fingerprint }]),
            },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        childClose = once(child, 'close', {
            signal: AbortSignal.timeout(
                soak ? PRODUCT_SOAK_TIMING.budgetMs : 45000 + 20000 * (cycleCount - 1),
            ),
        });
        void childClose.catch(() => {});
        let stdout = '',
            stderr = '',
            excess = false;
        child.stdout!.on('data', (chunk: Buffer) => {
            if (stdout.length + chunk.length > 65536) excess = true;
            else stdout += chunk.toString('utf8');
        });
        child.stderr!.on('data', (chunk: Buffer) => {
            if (stderr.length + chunk.length > 65536) excess = true;
            else stderr += chunk.toString('utf8');
        });
        const ready = `Diagnostic Hub gateway listening on 127.0.0.1:${port}. Place behind HTTPS for website use.\n`;
        const deadline = performance.now() + 10000;
        let endpoint;
        while (
            !excess &&
            performance.now() < deadline &&
            child.exitCode === null &&
            child.signalCode === null
        ) {
            endpoint = /^Debugger listening on (ws:\/\/127\.0\.0\.1:[0-9]+\/[0-9a-f-]+)$/m.exec(
                stderr,
            )?.[1];
            if (endpoint && stdout === ready) break;
            await pause(25);
        }
        assert.ok(
            endpoint && stdout === ready && !excess,
            'Owned Gateway startup was not observed.',
        );
        const ownedSampler = await openGatewayRuntimeSamples({
            child,
            root,
            entrySHA256: admitted.entrySHA256,
            endpoint,
            gcMode: mode,
        });
        sampler = ownedSampler;
        const before = await ownedSampler.sample();
        const cycles = [];
        let totalCycles = 0;
        let lastCheckpoint = before;
        const exercise = async (phase: string, phaseOrdinal: number) => {
            const ordinal = ++totalCycles;
            if (ordinal > 1) {
                target = createTarget(targetPort);
                const current = await target.start();
                assert.equal(current.host, host);
                assert.equal(current.port, targetPort);
                assert.equal(current.fingerprint, fingerprint);
            }
            const session = target.sessionInput(randomBytes(16).toString('hex'));
            workload = prepareFinalGatewaySession(
                { port, token, version: '0.6.0', ...session },
                {
                    request,
                    setTimer: setTimeout,
                    clearTimer: clearTimeout,
                    now: () => performance.now(),
                },
            ).start();
            const publicSession = await Promise.race([workload.result, target.failure]);
            await workload.closed;
            await target.close();
            const fixture = target.verifyComplete();
            const owners = await target.closed;
            for (const key of [
                'sockets',
                'clients',
                'sessions',
                'channels',
                'listeners',
                'pendingOperations',
                'unknownOperations',
                'timers',
            ])
                assert.equal(owners[key], 0);
            assert.ok(
                owners.listenerCloseAck &&
                    owners.listenerCloseEvent &&
                    owners.zeroTCPConnectionsObserved,
            );
            const checkpoint: typeof before = await ownedSampler.sample();
            assert.ok(checkpoint.monotonicMs > lastCheckpoint.monotonicMs);
            lastCheckpoint = checkpoint;
            assert.deepEqual(
                checkpoint.socketCensus,
                before.socketCensus,
                'Gateway retained a socket across cycles.',
            );
            return {
                sequence: ordinal,
                phase,
                phaseOrdinal,
                publicSession,
                fixture,
                targetClosure: owners,
                checkpoint,
            };
        };
        const measurement = soak
            ? await observeStagedSoak(exercise, async (row: unknown) => {
                  const bytes = JSON.stringify(row) + '\n';
                  assert.ok(Buffer.byteLength(bytes) < 128 * 1024);
                  await timeline!.write(bytes);
                  await timeline!.sync();
              })
            : null;
        if (!soak)
            for (let ordinal = 1; ordinal <= cycleCount; ordinal++)
                cycles.push(await exercise('preflight', ordinal));
        const { processIdentity, runtime } = ownedSampler;
        sampler = undefined;
        const inspectorClose = await ownedSampler.close();
        closeRequested = true;
        assert.equal(child.kill('SIGTERM'), true);
        assert.deepEqual(await childClose, [0, null]);
        assert.equal(excess, false);
        assert.deepEqual(await admit(archive, expectedSHA256, root, sourceCommit), admitted);
        await fs.writeFile(
            path.resolve(output),
            JSON.stringify(
                {
                    ...(measurement
                        ? {
                              kind: 'staged-gateway-ssh-endurance/v1',
                              observationScope: 'stock Gateway public SSH session lifecycle',
                              ...measurement,
                              initialCheckpoint: before,
                              lastCheckpoint,
                              totalCycles,
                              timelineSHA256: hash(await fs.readFile(timelinePath)),
                          }
                        : cycleCount === 1
                          ? {
                                kind: 'shipping-gateway-inspected-session-samples/v1',
                                checkpoints: [
                                    { phase: 'before-public-session', ...before },
                                    { phase: 'after-public-session', ...cycles[0].checkpoint },
                                ],
                                publicSession: cycles[0].publicSession,
                                fixture: cycles[0].fixture,
                                observationScope: 'shipping-entry-and-one-stock-local-ssh-session',
                            }
                          : {
                                kind: 'shipping-gateway-inspected-session-series/v1',
                                initialCheckpoint: before,
                                cycles,
                                observationScope:
                                    'shipping-entry-and-repeated-stock-local-ssh-sessions',
                            }),
                    ...admitted,
                    observerCommit: git('rev-parse', 'HEAD').toString().trim(),
                    runtime: {
                        platform: process.platform,
                        arch: process.arch,
                        osRelease: release(),
                        ...runtime,
                        executableSHA256,
                        ...processIdentity,
                    },
                    normalDirectProcessExit: true,
                    inspectorClose,
                    releaseAcceptance: false,
                },
                null,
                2,
            ) + '\n',
            { flag: 'wx', mode: 0o600 },
        );
    } catch (error) {
        firstFailure = error;
        throw error;
    } finally {
        const retireSampler = async () => {
            await sampler?.close();
        };
        const retireChild = retireSampler().finally(() => {
            if (child && child.exitCode === null && child.signalCode === null && !closeRequested)
                child.kill('SIGTERM');
        });
        const joined = await Promise.allSettled([
            retireChild,
            target.close(),
            workload?.closed,
            childClose,
            timeline?.close(),
        ]);
        const failures = joined
            .filter((result) => result.status === 'rejected')
            .map((result) => result.reason);
        if (failures.length > 0)
            throw new AggregateError(
                firstFailure === undefined ? failures : [firstFailure, ...failures],
                'Shipping Gateway observation cleanup failed.',
            );
    }
}

await main();
