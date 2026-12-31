import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile, realpath } from 'node:fs/promises';
import { request } from 'node:http';
import { createServer } from 'node:https';
import { shippingTarget } from './shipping-target';
import { createServer as bind, type AddressInfo } from 'node:net';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { gunzipSync } from 'node:zlib';
import { GATEWAY_PAYLOAD_FILES } from '../../scripts/lib/gateway-lock-plan.mjs';
import { inspectOwnedGatewayTar } from '../../scripts/lib/gateway-tar.mjs';
import { openGatewayRuntimeSamples } from '../../scripts/lib/gateway-runtime-samples.mjs';
import { verifyInstalledSsh } from '../../scripts/verify-shipping-ssh2.cjs';

const host = '127.0.0.1';
const entry = 'dist-gateway/main.cjs';
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

async function availablePort() {
    const server = bind();
    // Exercise the default unprivileged Gateway port on this isolated worker.
    // Keep it distinct from the OS ephemeral ports for SSH, TLS and the observer.
    server.listen(8787, host);
    await once(server, 'listening', { signal: AbortSignal.timeout(5000) });
    const { port } = server.address() as AddressInfo;
    await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
    );
    return port;
}

/** Drive a checked Gateway TAR through the HTTPS boundary used by the shipping website. */
export async function packagedWebGateway(
    origin: string,
    gcMode: 'normal' | 'forced',
    maximumRunMs = 85_000,
) {
    const installation = process.env.HUB_STOCK_GATEWAY_ROOT;
    const archiveFile = process.env.HUB_STOCK_GATEWAY_ARCHIVE;
    const expected = process.env.HUB_STOCK_GATEWAY_SHA256;
    const certRoot = process.env.HUB_STOCK_GATEWAY_CERT_ROOT;
    assert.ok(installation && archiveFile && expected && certRoot);
    assert.ok(Number.isSafeInteger(maximumRunMs) && maximumRunMs > 0 && maximumRunMs <= 2_400_000);
    assert.match(expected, /^[0-9a-f]{64}$/);
    const root = await realpath(installation);
    const bytes = await readFile(archiveFile);
    assert.equal(hash(bytes), expected);
    const files = new Map<string, Buffer>();
    for (const filename of GATEWAY_PAYLOAD_FILES) {
        files.set(filename, await readFile(path.join(root, filename)));
    }
    inspectOwnedGatewayTar(gunzipSync(bytes, { maxOutputLength: 2 * 1024 ** 2 }), files);
    const entrySHA256 = hash(files.get(entry)!);
    const archive = { name: path.basename(archiveFile), bytes: bytes.length, sha256: expected };
    const executable = await realpath(process.execPath);
    const port = await availablePort();
    const tls = {
        key: await readFile(path.join(certRoot, 'key.pem')),
        cert: await readFile(path.join(certRoot, 'cert.pem')),
    };
    verifyInstalledSsh(root);
    assert.match(origin, /^https?:\/\/127\.0\.0\.1:[0-9]+$/);
    const token = randomBytes(32).toString('hex');
    const target = await shippingTarget();
    const child = spawn(executable, ['--inspect=127.0.0.1:0', path.join(root, entry)], {
        cwd: root,
        env: {
            PATH: `${path.dirname(executable)}:/usr/bin:/bin`,
            LANG: 'C.UTF-8',
            NODE_ENV: 'production',
            HUB_GATEWAY_HOST: host,
            HUB_GATEWAY_PORT: String(port),
            HUB_ALLOWED_ORIGINS: origin,
            HUB_GATEWAY_TOKEN: token,
            HUB_TARGETS_JSON: JSON.stringify([
                { host, port: target.options.port, fingerprint: target.pinned },
            ]),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    const closed = once(child, 'close', { signal: AbortSignal.timeout(maximumRunMs) });
    void closed.catch(() => {});
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout = (stdout + chunk).slice(-16384)));
    child.stderr.on('data', (chunk: Buffer) => (stderr = (stderr + chunk).slice(-16384)));
    const proxy = createServer(tls, (client, response) => {
        const upstream = request(
            {
                host,
                port,
                method: client.method,
                path: client.url,
                headers: client.headers,
                agent: false,
            },
            (incoming) => {
                response.writeHead(incoming.statusCode ?? 502, incoming.headers);
                incoming.pipe(response);
                response.on('close', () => incoming.destroy());
            },
        );
        upstream.on('error', () => {
            if (response.destroyed || response.writableEnded) return;
            if (response.headersSent) response.destroy();
            else response.writeHead(502).end();
        });
        // A navigation can drop a response after the request body has finished.
        // Propagate cancellation even if the Gateway is still waiting on SSH and
        // has not sent headers. Never manufacture the release by cancelling SSH here.
        response.once('close', () => {
            if (!response.writableFinished) upstream.destroy();
        });
        client.on('aborted', () => upstream.destroy());
        client.pipe(upstream);
    });
    let observer: Awaited<ReturnType<typeof openGatewayRuntimeSamples>> | undefined;
    async function close() {
        const failures: unknown[] = [];
        if (proxy.listening) {
            await new Promise<void>((resolve) => {
                proxy.close((error) => {
                    if (error) failures.push(error);
                    resolve();
                });
                proxy.closeAllConnections();
            });
        }
        let inspectorExit;
        try {
            inspectorExit = await observer?.close();
        } catch (error) {
            failures.push(error);
        }
        try {
            assert.ok(child.kill('SIGTERM'), 'Could not request normal Gateway shutdown.');
            assert.deepEqual(await closed, [0, null]);
        } catch (error) {
            failures.push(error);
            child.kill('SIGKILL');
        }
        try {
            await target.close();
            assert.equal(target.connectedSessions(), 0);
            assert.equal(hash(await readFile(archiveFile!)), archive.sha256);
        } catch (error) {
            failures.push(error);
        }
        if (failures.length) throw new AggregateError(failures, 'Gateway lifecycle failed.');
        return { inspectorExit, normalGatewayExit: true, sshFixtureClosed: true };
    }
    try {
        let endpoint;
        for (let i = 0; i < 100; i++) {
            assert.equal(child.exitCode, null, 'Shipping Gateway retired before attachment.');
            endpoint = /^Debugger listening on (ws:\/\/127\.0\.0\.1:[0-9]+\/[a-z0-9-]+)$/m.exec(
                stderr,
            )?.[1];
            if (endpoint && stdout.includes(`Diagnostic Hub gateway listening on ${host}:${port}.`))
                break;
            await wait(50);
        }
        assert.ok(
            endpoint && stdout.includes(`Diagnostic Hub gateway listening on ${host}:${port}.`),
        );
        observer = await openGatewayRuntimeSamples({ child, root, entrySHA256, endpoint, gcMode });
        const initial = await observer.sample();
        proxy.listen(0, host);
        await once(proxy, 'listening', { signal: AbortSignal.timeout(5000) });
        const url = 'https://' + host + ':' + (proxy.address() as AddressInfo).port;
        return {
            url,
            ...target,
            archive,
            token,
            descriptor: { url, token, options: target.options },
            identity: observer.processIdentity,
            loader: await observer.loader(),
            async snapshotOwners() {
                return { product: await observer!.owners(), target: target.snapshot() };
            },
            runtime: observer.runtime,
            retainedControl: observer.retainedControl,
            initial,
            checkpoint: async () => {
                const tokenHeaders = {
                    Origin: origin,
                    Authorization: `Bearer ${token}`,
                    Connection: 'close',
                };
                const settled = performance.now() + 10000;
                for (;;) {
                    const state = await observer!.owners();
                    if (
                        state.sessions === 0 &&
                        state.retiringSessions === 0 &&
                        state.ownedSessions === 0 &&
                        state.inFlight === 0 &&
                        state.requestTasks === 0 &&
                        state.httpResponses === 0 &&
                        state.httpSockets === 0 &&
                        !target.connectedSessions()
                    )
                        break;
                    assert.ok(
                        performance.now() < settled,
                        'The Gateway did not settle after the last UI disconnect.',
                    );
                    await wait(50);
                }
                const health = await fetch(`http://${host}:${port}/api/health`, {
                    headers: tokenHeaders,
                    signal: AbortSignal.timeout(5000),
                });
                assert.equal(health.status, 200);
                const { activeSessions } = await health.json();
                assert.equal(activeSessions, 0);
                assert.equal(target.connectedSessions(), 0);
                for (let i = 0; i < 40; i++) {
                    // The client can read the last body byte before the Gateway
                    // sees close. Wait for its own HTTP owners to retire before
                    // the two /proc reads. A partially observed census still fails.
                    const owners = await observer!.owners();
                    if (
                        owners.requestTasks !== 0 ||
                        owners.httpSockets !== 0 ||
                        owners.httpResponses !== 0 ||
                        owners.httpBodyReaders !== 0
                    ) {
                        await wait(50);
                        continue;
                    }
                    const observed = await observer!.sample();
                    if (observed.socketCensus.sha256 === initial.socketCensus.sha256) {
                        const product = await observer!.owners();
                        for (const k of [
                            'requestTasks',
                            'httpSockets',
                            'httpResponses',
                            'httpBodyReaders',
                            'pendingConnections',
                            'sessions',
                            'inFlight',
                            'ownedSessions',
                            'retiringSessions',
                        ])
                            assert.equal(product[k], 0, k);
                        // The shipped server sweeps completed attempt records every 30s, and
                        // bounds both attempt caches at 128. All active connections must be gone.
                        for (const key of ['connectionAttempts', 'cancelledAttemptCache']) {
                            assert.ok(
                                Number.isSafeInteger(product[key]) &&
                                    product[key] >= 0 &&
                                    product[key] <= 128,
                            );
                        }
                        assert.equal(product.serverListening, true);
                        assert.equal(product.stopping, false);
                        assert.equal(product.cleanupTimers, 1);
                        assert.deepEqual(product.allSessionOwners, []);
                        return {
                            observed,
                            product,
                            target: target.quiescent(),
                            activeSessions,
                            baselineSockets: initial.socketCensus,
                        };
                    }
                    await wait(50);
                }
                throw Error('The shipping Gateway retained unexpected sockets after disconnect.');
            },
            close,
        };
    } catch (error) {
        try {
            await close();
        } catch (cleanup) {
            const stage = stderr.includes('Gateway could not bind its configured address.')
                ? 'bind'
                : !stdout.includes('Diagnostic Hub gateway listening on')
                  ? 'launch'
                  : observer
                    ? 'initial observation'
                    : 'runtime attachment';
            const code = (error as NodeJS.ErrnoException | undefined)?.code;
            throw new AggregateError(
                [error, cleanup],
                'Gateway startup and cleanup failed at ' +
                    stage +
                    (typeof code === 'string' && /^E[A-Z_]{1,24}$/.test(code)
                        ? ' (' + code + ')'
                        : ''),
            );
        }
        throw error;
    }
}
