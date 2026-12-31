import assert from 'node:assert/strict';
import { gatewayFixture } from './gateway';
import { SshSession } from '../../backend/ssh/session';
import { sshCaptureBackend } from '../../src/features/automation/capture/ssh-backend';
import { FlowRunner } from '../../src/features/automation/runner';
import type { AutomationPlan } from '../../shared/automation';
import type { CaptureRepository } from '../../shared/capture-store';
import { Owners, captureDiagnostic } from './memory-resource-core';
import { deferred, until } from './serial-capture';
import { SshCloseObservation } from './ssh-close-observation';
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Real authenticated loopback SSH, production stream/ACK/client/runner; synthetic bytes only. */
export async function sshCycle(store: CaptureRepository, payloadBytes: number, owners: Owners) {
    let channels = 0,
        pumps = 0,
        writes = 0;
    let acknowledged = 0,
        pendingBytes = 0;
    let pendingStream: 'stdout' | 'stderr' | undefined;
    let totals = { stdout: 0, stderr: 0 };
    let credit: ReturnType<typeof deferred> | undefined;
    const peerClose = new SshCloseObservation();
    const server = await gatewayFixture(undefined, {
        exec: (_command, channel) => {
            writes++;
            acknowledged = pendingBytes = 0;
            pendingStream = undefined;
            totals = { stdout: 0, stderr: 0 };
            let closed = false;
            let finishWrite: (() => void) | undefined;
            channels++;
            peerClose.server(channel);
            const release = owners.take('channel', 'loopback exec');
            channel.once('close', () => {
                closed = true;
                credit?.resolve();
                finishWrite?.();
                channels--;
                release();
            });
            channel.on('error', () => {});
            channel.on('end', () => channel.close());
            channel.resume();
            pumps++;
            const done = owners.take('producer', 'stdout/stderr pump');
            void (async () => {
                try {
                    for (
                        let offset = 0;
                        offset < payloadBytes && !channel.destroyed;
                        offset += 32768
                    ) {
                        // Bound the synthetic producer below ssh2's shared two-MiB
                        // channel window. Switching stdout/stderr while blocked can
                        // repeat a stale write callback on window adjustment.
                        while (!closed && offset - acknowledged >= 768 * 1024) {
                            credit = deferred();
                            await credit.promise;
                            credit = undefined;
                        }
                        if (closed) return;
                        const sink = offset % 65536 ? channel.stderr : channel;
                        await new Promise<void>((resolve, reject) => {
                            finishWrite = resolve;
                            sink.write(
                                Buffer.alloc(Math.min(32768, payloadBytes - offset), 65),
                                (error) => (error ? reject(error) : resolve()),
                            );
                        });
                        finishWrite = undefined;
                        if (closed) return;
                    }
                    if (!channel.destroyed) {
                        channel.exit(0);
                        channel.end();
                    }
                } catch {
                    channel.close();
                } finally {
                    pumps--;
                    done();
                }
            })();
            return true;
        },
    });
    const ssh = new SshSession();
    const releaseServer = owners.take('server', 'authenticated loopback');
    try {
        await ssh.connect(server.options, async (value) => value === server.pinned);
        const rpc = (request: Parameters<SshSession['automationStream']>[0]) =>
            owners.join('rpc-ack', 'SSH stream request', async () => {
                const result = await ssh.automationStream(request);
                if (
                    result &&
                    typeof result === 'object' &&
                    'type' in result &&
                    result.type === 'data' &&
                    'totalBytes' in result &&
                    typeof result.totalBytes === 'number'
                ) {
                    assert.ok(
                        'stream' in result &&
                            (result.stream === 'stdout' || result.stream === 'stderr'),
                    );
                    assert.equal(pendingStream, undefined);
                    pendingStream = result.stream;
                    pendingBytes = result.totalBytes;
                }
                if (
                    request &&
                    typeof request === 'object' &&
                    'action' in request &&
                    request.action === 'ack'
                ) {
                    assert.ok(pendingStream);
                    totals[pendingStream] += pendingBytes;
                    pendingStream = undefined;
                    acknowledged += pendingBytes;
                    pendingBytes = 0;
                    credit?.resolve();
                }
                return result;
            });
        const transport = {
            automationStream: rpc,
            automationConnection: () => ssh.automationConnection,
        };
        const makePlan = (commands: string[]): AutomationPlan => ({
            transport: 'ssh',
            start: null,
            repeatSeconds: null,
            timeoutSeconds: 30,
            serial: { lineEnding: 'CR', prompt: 'board# ', timestampPrefix: '' },
            steps: commands.map((command, i) => ({
                id: `ssh-step-${i}`,
                command,
                name: command,
                enabled: true,
                delaySeconds: 0,
            })),
        });
        let completion = '',
            lastState = '',
            lastMessage = '';
        let phase = 'initial';
        let lastCapture: ReturnType<typeof captureDiagnostic> | null = null;
        const runner = new FlowRunner(
            (state) => {
                lastState = state.state;
                lastMessage = state.message;
            },
            (row) => {
                completion = row.completion;
                lastCapture = captureDiagnostic(row);
            },
        );
        await runner.start(
            makePlan(['fixture']),
            sshCaptureBackend(
                transport,
                store,
                'local-client',
                { endpoint: 'synthetic loopback' },
                () => ssh.isConnected,
            ),
        );
        const completed = () => {
            const stored = lastCapture?.stored;
            assert.ok(stored);
            assert.equal(stored.state, 'complete');
            assert.equal(stored.failure, null);
            assert.equal(stored.observedBytes, payloadBytes);
            assert.equal(stored.committedBytes, payloadBytes);
            assert.equal(acknowledged, payloadBytes);
            assert.equal(pendingStream, undefined);
            assert.equal(totals.stdout, payloadBytes / 2);
            assert.equal(totals.stderr, payloadBytes / 2);
            return {
                acknowledged,
                ...totals,
                committed: stored.committedBytes,
                observed: stored.observedBytes,
                completion,
            };
        };
        const details = () =>
            JSON.stringify({ phase, lastState, lastMessage, lastCapture, writes, channels, pumps });
        assert.equal(lastState, 'finished', details());
        assert.equal(completion, 'exit');
        const initial = completed();
        await until(() => channels === 0 && pumps === 0);
        const gate = deferred();
        let entered = false;
        phase = 'cancel';
        const slow = new Proxy(store, {
            get(target, key) {
                if (key === 'append')
                    return async (...args: Parameters<CaptureRepository['append']>) => {
                        entered = true;
                        await gate.promise;
                        return target.append(...args);
                    };
                return Reflect.get(target, key);
            },
        });
        const pending = runner.start(
            makePlan(['cancelled', 'never-send']),
            sshCaptureBackend(
                transport,
                slow,
                'local-client',
                { endpoint: 'synthetic loopback' },
                () => ssh.isConnected,
            ),
        );
        try {
            await until(() => entered);
            runner.cancel();
            await turn();
            assert.equal(runner.busy, true, 'SSH pending append retains cleanup ownership.');
        } finally {
            gate.resolve();
        }
        await pending;
        assert.equal(completion, 'cancelled');
        const cancelled = completion;
        assert.equal(writes, 2);
        assert.equal(runner.busy, false);
        // Runner completion must join the local client channel and host ownership.
        // The synthetic server can deliver its own close event on a later tick.
        const host = ssh.ownershipSnapshot;
        assert.equal(host.independentExecution, 0, 'Runner still owns the host execution.');
        assert.equal(host.streams.currentStates, 0, 'Runner still owns a stream state.');
        assert.equal(host.streams.producers, 0, 'Runner still owns a stream producer.');
        assert.ok(
            host.connections.every(({ channels, opening }) => channels === 0 && opening === 0),
            'Runner completion must join every local channel close.',
        );
        assert.equal(
            await peerClose.waitServerClose(),
            true,
            'Peer channel close was not observed.',
        );
        assert.equal(channels, 0, 'Peer close acknowledgement did not retire the fixture channel.');
        await until(() => pumps === 0);
        phase = 'rearm';
        await runner.start(
            makePlan(['rearmed']),
            sshCaptureBackend(
                transport,
                store,
                'local-client',
                { endpoint: 'synthetic loopback' },
                () => ssh.isConnected,
            ),
        );
        assert.equal(writes, 3);
        assert.equal(lastState, 'finished', details());
        assert.equal(completion, 'exit');
        return { initial, cancelled, rearmed: completed(), commands: writes };
    } finally {
        ssh.disconnect();
        try {
            await until(() => server.connectedSessions() === 0 && channels === 0 && pumps === 0);
        } finally {
            await server.close();
            peerClose.dispose();
            releaseServer();
        }
        assert.equal(ssh.isConnected, false);
    }
}
