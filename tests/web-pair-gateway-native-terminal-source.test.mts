import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import https from 'node:https';
import type http from 'node:http';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ssh2 from 'ssh2';
import { createGateway } from '../gateway/server.ts';
import { openWebPairTlsBoundary } from '../scripts/lib/web-pair-tls-boundary.mjs';
import { createOwnedWebPairTlsProfile } from '../scripts/lib/web-pair-tls-profile.mjs';
import { createNativeGatewayPtyOwner } from './fixtures/gateway-native-pty-channel.mjs';
import { prepareNativeShippingGatewayTarget } from './fixtures/shipping-gateway-ssh-native.mts';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');

test(
    'local actual Gateway source and native SSH PTY over genuine TLS (no browser or package claim)',
    { timeout: 25000 },
    async () => {
        const native = createNativeGatewayPtyOwner(
            fileURLToPath(new URL('./fixtures/gateway-linux-pty-owner.py', import.meta.url)),
        );
        const peer = prepareNativeShippingGatewayTarget(
            ssh2,
            true,
            'stock-browser-with-clock',
            native,
        );
        const origin = 'http://127.0.0.1:32100';
        const token = randomBytes(32).toString('hex');
        const tls = await createOwnedWebPairTlsProfile(
            process.env.RUNNER_TEMP,
            process.env.HUB_PRIVATE_CERTUTIL,
        );
        const { host, port, fingerprint, username, password } = await peer.start();
        const gateway = createGateway({
            token,
            origins: [origin],
            targets: [{ host, port, fingerprint }],
        });
        gateway.server.listen(0, '127.0.0.1');
        await once(gateway.server, 'listening');
        const address = gateway.server.address();
        assert.ok(address && typeof address === 'object');
        const boundary = await openWebPairTlsBoundary({
            ...tls.tlsFiles(),
            origin,
            upstreamPort: address.port,
            enableExactTerminal: true,
        });
        function open(method: string, route: string, value?: any) {
            const body = value === undefined ? undefined : JSON.stringify(value);
            return new Promise<{ response: http.IncomingMessage; closed: Promise<unknown> }>(
                (resolve, reject) => {
                    const upstream = https.request(
                        boundary.url + route,
                        {
                            method,
                            ca: tls.localAuthority(),
                            agent: false,
                            headers: {
                                Origin: origin,
                                ...(method === 'OPTIONS'
                                    ? {
                                          'Access-Control-Request-Method': 'POST',
                                          'Access-Control-Request-Headers':
                                              'authorization,content-type',
                                      }
                                    : {
                                          Authorization: 'Bearer ' + token,
                                          ...(body === undefined
                                              ? {}
                                              : {
                                                    'Content-Type': 'application/json',
                                                    'Content-Length': Buffer.byteLength(body),
                                                }),
                                      }),
                            },
                        },
                        (response) => resolve({ response, closed }),
                    );
                    const closed = once(upstream, 'close');
                    void closed.catch(() => {});
                    upstream.once('error', reject);
                    upstream.end(body);
                },
            );
        }
        async function finish(value: ReturnType<typeof open>, status: number) {
            const { response, closed } = await value;
            const all: Buffer[] = [];
            for await (const bytes of response) all.push(bytes);
            await closed;
            assert.equal(response.statusCode, status);
            assert.equal(response.headers['access-control-allow-origin'], origin);
            assert.equal(response.complete, true);
            return Buffer.concat(all);
        }
        async function exercise() {
            const control = { host, port, username, auth: 'password' };
            assert.deepEqual(
                JSON.parse(await finish(open('POST', '/api/fingerprint', control), 200)),
                { fingerprint },
            );
            const attemptId = randomBytes(16).toString('hex');
            const created = JSON.parse(
                await finish(
                    open('POST', '/api/sessions', {
                        ...control,
                        password,
                        expectedFingerprint: fingerprint,
                        attemptId,
                    }),
                    201,
                ),
            );
            const route = '/api/sessions/' + created.sessionId;
            assert.equal((await finish(open('OPTIONS', route + '/terminal'), 204)).length, 0);
            const terminal = open('POST', route + '/terminal', {
                id: randomUUID(),
                cols: 80,
                rows: 24,
            });
            const [snapshot, clock] = await Promise.all([
                finish(open('POST', route + '/snapshot'), 200),
                finish(open('POST', route + '/clock'), 200),
            ]);
            assert.deepEqual(JSON.parse(clock), { status: 'unavailable', reason: 'unsupported' });
            assert.deepEqual(
                JSON.parse(snapshot).results.map((row: any) => {
                    assert.equal(row.truncated, false);
                    return {
                        id: row.id,
                        status: row.status,
                        exitCode: row.exitCode,
                        stdoutSHA256: digest(row.stdout),
                        stderrSHA256: digest(row.stderr),
                    };
                }),
                peer.expectedProbes,
            );
            assert.equal(await boundary.terminalReady, true);
            assert.equal((await terminal).response.complete, false);
            peer.authorizeTerminalDisconnect();
            assert.deepEqual(JSON.parse(await finish(open('DELETE', route), 200)), {
                disconnected: true,
            });
            await finish(terminal, 200);
            const closed = await boundary.close();
            assert.equal(closed.rejected, 0);
            assert.equal(closed.requests, 7);
            assert.equal(closed.handlers + closed.sockets, 0);
        }
        try {
            await Promise.race([exercise(), peer.failure]);
        } finally {
            await Promise.all([gateway.close(), peer.close(), peer.closed]);
            await boundary.close().catch(() => {});
            await tls.release();
        }
        const stock = peer.verifyComplete();
        assert.equal(stock.counts.execs, 42);
        assert.equal(stock.counts.sessions, 43);
        assert.equal(stock.terminalRetired, true);
        assert.equal(
            gateway.ownershipSnapshot.httpSockets + gateway.ownershipSnapshot.ownedSessions,
            0,
        );
    },
);
