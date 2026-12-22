import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import ssh2 from 'ssh2';
import { SshSession } from '../backend/ssh/session.ts';
import { TERMINAL_STALL_MS } from '../shared/terminal.ts';
import {
    gatewayPtyClosurePhase,
    knownGatewayPtyProgress,
} from '../scripts/lib/gateway-pty-closure-phases.mjs';
import { createGateway } from '../gateway/server.ts';
import { prepareNativeShippingGatewayTarget } from './fixtures/shipping-gateway-ssh-native.mts';
import { createNativeGatewayPtyOwner } from './fixtures/gateway-native-pty-channel.mjs';
import { startGatewayTerminalStreamOwner } from './fixtures/gateway-terminal-stream-owner.mjs';
import { prepareFinalGatewaySession } from '../scripts/lib/final-gateway-session.mjs';

for (const mode of ['one-step', 'explicit-terminal-first', 'concurrent-terminal-close'] as const)
    test(
        'Gateway source ' + mode + ' retires one real PTY and 42 fixed execs',
        { timeout: 29000 },
        async () => {
            const terminal = createNativeGatewayPtyOwner(
                fileURLToPath(new URL('./fixtures/gateway-linux-pty-owner.py', import.meta.url)),
            );
            const fixture = prepareNativeShippingGatewayTarget(
                ssh2,
                true,
                'stock-browser-with-clock',
                terminal,
            );
            const target = await fixture.start();
            const token = randomBytes(32).toString('hex');
            const gateway = createGateway({
                token,
                origins: ['http://127.0.0.1'],
                targets: [
                    {
                        host: target.host,
                        port: target.port,
                        fingerprint: target.fingerprint,
                    },
                ],
            });
            gateway.server.listen(0, '127.0.0.1');
            await once(gateway.server, 'listening');
            let competingDelete: Promise<void> | undefined;
            try {
                const address = gateway.server.address();
                assert.ok(address && typeof address === 'object');
                const workload = prepareFinalGatewaySession(
                    {
                        ...fixture.sessionInput(randomBytes(16).toString('hex')),
                        port: address.port,
                        version: '0.6.0',
                        token,
                    },
                    {
                        request,
                        setTimer: setTimeout,
                        clearTimer: clearTimeout,
                        now: () => performance.now(),
                    },
                    true,
                    (scope) => {
                        const id = randomBytes(16).toString('hex');
                        const stream = startGatewayTerminalStreamOwner({ ...scope, request, id });
                        return {
                            ...stream,
                            async retireBeforeSession() {
                                if (mode === 'one-step') return;
                                const explicitDelete = async () => {
                                    const response = await fetch(
                                        'http://127.0.0.1:' +
                                            scope.port +
                                            '/api/sessions/' +
                                            scope.session +
                                            '/terminal/' +
                                            id,
                                        {
                                            method: 'DELETE',
                                            headers: {
                                                Origin: 'http://127.0.0.1',
                                                Authorization: 'Bearer ' + scope.token,
                                                Connection: 'close',
                                            },
                                        },
                                    );
                                    const body = await response.json();
                                    if (response.status === 200)
                                        assert.deepEqual(body, { closed: true });
                                    else {
                                        assert.equal(mode, 'concurrent-terminal-close');
                                        assert.ok([404, 409].includes(response.status));
                                    }
                                };
                                if (mode === 'concurrent-terminal-close') {
                                    competingDelete = explicitDelete();
                                    void competingDelete.catch(() => {});
                                    return; // Start the competing public request before issuing the ordinary session DELETE.
                                }
                                await explicitDelete();
                                if (mode === 'explicit-terminal-first') {
                                    await stream.result;
                                    await stream.closed;
                                }
                            },
                            authorizeDisconnect() {
                                stream.authorizeDisconnect();
                                fixture.authorizeTerminalDisconnect();
                            },
                        };
                    },
                ).start();
                const evidence = await Promise.race([workload.result, fixture.failure]);
                await workload.closed;
                if (mode === 'concurrent-terminal-close') {
                    assert.ok(competingDelete);
                    await competingDelete;
                }
                assert.deepEqual(evidence.terminalProof, {
                    liveOutputBeforeEof: true,
                    terminalHttpEof: true,
                    ownedRequestClosed: true,
                });
                assert.equal(evidence.actualConcurrentClockUnsupported, true);
                assert.equal(evidence.releaseAcceptance, false);
            } finally {
                const endingGateway = gateway.close();
                const endingPeer = fixture.close();
                await Promise.all([endingGateway, endingPeer, fixture.closed]);
            }
            const peer = fixture.verifyComplete();
            assert.equal(peer.counts.execs, 42);
            assert.equal(peer.counts.sessions, 43);
            assert.equal(peer.terminalPtyRequests, 1);
            assert.equal(peer.terminalShells, 1);
            assert.equal(peer.terminalRetired, true);
            assert.equal(gateway.ownershipSnapshot.httpSockets, 0);
            assert.equal(gateway.ownershipSnapshot.requestTasks, 0);
            assert.equal(gateway.ownershipSnapshot.ownedSessions, 0);
        },
    );

test('Gateway terminal retirement admission remains closed even without an active terminal', async () => {
    const ssh = new SshSession();
    await ssh.retireGatewayTerminals();
    await assert.rejects(
        ssh.openTerminal({ id: 'x'.repeat(32), cols: 80, rows: 24 }, () => {}),
        /gateway is closing this terminal/,
    );
});

test('Gateway terminal retirement deadline does not acknowledge an unclosed owner', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const ssh = new SshSession();
    const controlled = ssh as unknown as { terminals: Set<unknown> };
    let closed = 0,
        returnCaptured!: () => void;
    const returned = new Promise<void>((resolve) => {
        returnCaptured = resolve;
    });
    const terminal = {
        close() {
            closed++;
        },
        join() {
            return returned;
        },
    };
    controlled.terminals.add(terminal);
    const pending = ssh.retireGatewayTerminals();
    const refused = assert.rejects(pending, /retirement was not acknowledged/);
    t.mock.timers.tick(TERMINAL_STALL_MS);
    await refused;
    assert.ok(controlled.terminals.has(terminal));
    assert.equal(closed, 1);
    returnCaptured();
    await assert.rejects(pending, /retirement was not acknowledged/);
});
test('live Gateway custody progress exports fixed phase names only', () => {
    const progress = gatewayPtyClosurePhase('terminal-http-ready');
    assert.ok(knownGatewayPtyProgress(progress));
    assert.equal(gatewayPtyClosurePhase('private arbitrary data'), null);
    assert.equal(knownGatewayPtyProgress(progress + ' private data'), false);
    assert.equal(
        knownGatewayPtyProgress('HUB_GATEWAY_PTY_PROGRESS=terminal-http-ready\nraw'),
        false,
    );
});
