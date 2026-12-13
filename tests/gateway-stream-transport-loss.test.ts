import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createGateway } from '../gateway/server';
import { streamResult } from '../shared/ssh-stream-rpc';
import { openOwnedRearmPeer, oldCommand } from './fixtures/ssh-transport-loss-owned-peer';

for (const closeExplicitly of [false, true])
    test(
        closeExplicitly
            ? 'explicit Gateway disconnect retires a socket-loss drain immediately'
            : 'Gateway retains the authenticated stream owner after its SSH socket drops',
        { timeout: 15000 },
        async () => {
            const peer = await openOwnedRearmPeer();
            const token = 'test-only-gateway-stream-ownership-token';
            const origin = 'http://127.0.0.1:5173';
            const gateway = createGateway({ token, origins: [origin], targets: [peer.descriptor] });
            try {
                gateway.server.listen(0, '127.0.0.1');
                await once(gateway.server, 'listening');
                const url = `http://127.0.0.1:${(gateway.server.address() as { port: number }).port}`;
                const post = (path: string, body: unknown) =>
                    fetch(url + path, {
                        method: 'POST',
                        headers: {
                            Origin: origin,
                            Authorization: `Bearer ${token}`,
                            'Content-Type': 'application/json',
                        },
                        body: JSON.stringify(body),
                        signal: AbortSignal.timeout(3500),
                    });
                const connected = await post('/api/sessions', {
                    host: peer.descriptor.host,
                    port: peer.descriptor.port,
                    expectedFingerprint: peer.descriptor.fingerprint,
                    username: 'engineer',
                    auth: 'password',
                    password: 'device-test-password',
                });
                assert.equal(connected.status, 201);
                const { sessionId: connection } = await connected.json();
                const rpc = (action: string, fields = {}) =>
                    post(`/api/sessions/${connection}/automation/stream/${action}`, {
                        protocol: 1,
                        action,
                        ...fields,
                    });
                const caps = await rpc('capabilities');
                assert.equal(caps.status, 200);
                const { epoch } = await caps.json();
                const id = 'gateway-loopback-drop-0001';
                const started = await rpc('start', {
                    epoch,
                    request: { id, connection, command: oldCommand, timeoutMs: 10000 },
                });
                assert.equal(started.status, 200);
                const { capability } = await started.json();
                assert.match(capability, /^[a-f0-9]{64}$/);

                await peer.dropStalledCommand();
                const owner = { id, connection, capability };
                const deniedStart = await rpc('start', {
                    epoch,
                    request: {
                        id: 'gateway-stale-start-0002',
                        connection,
                        command: oldCommand,
                        timeoutMs: 10000,
                    },
                });
                assert.equal(deniedStart.status, 409);
                await deniedStart.json();
                assert.equal(gateway.ownershipSnapshot.sessions, 1);
                if (closeExplicitly) {
                    const disconnected = await fetch(`${url}/api/sessions/${connection}`, {
                        method: 'DELETE',
                        headers: { Origin: origin, Authorization: `Bearer ${token}` },
                        signal: AbortSignal.timeout(3500),
                    });
                    assert.equal(disconnected.status, 200);
                    assert.deepEqual(await disconnected.json(), { disconnected: true });
                    const retiredRead = await rpc('read', owner);
                    assert.equal(retiredRead.status, 404);
                    await retiredRead.json();
                    assert.equal(gateway.ownershipSnapshot.ownedSessions, 0);
                    return;
                }
                const bogus = await rpc('read', { ...owner, capability: '0'.repeat(64) });
                assert.ok(!bogus.ok);
                await bogus.json();
                const read = await rpc('read', owner);
                assert.equal(
                    read.status,
                    200,
                    'public HTTP read must survive the verified SSH-only disconnect',
                );
                const event = await read.json();
                assert.equal(event.type, 'end');
                assert.equal(streamResult(event, id).completion, 'transport-error');
                const finalized = await rpc('finalize', owner);
                assert.equal(finalized.status, 200);
                assert.deepEqual(await finalized.json(), { ok: true });
                const repeated = await rpc('finalize', owner);
                assert.equal(repeated.status, 200);
                assert.deepEqual(await repeated.json(), { ok: true });
            } finally {
                try {
                    await gateway.close();
                    assert.equal(gateway.ownershipSnapshot.ownedSessions, 0);
                    assert.equal(gateway.ownershipSnapshot.cleanupTimers, 0);
                } finally {
                    await peer.close();
                }
            }
        },
    );
