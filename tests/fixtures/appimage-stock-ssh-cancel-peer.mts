import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import ssh2 from 'ssh2';
const { Server, utils } = ssh2;

const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

function bounded<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
    let timer: NodeJS.Timeout;
    return Promise.race([work, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error(label)), ms);
    })]).finally(() => clearTimeout(timer));
}

export const cancellationCommand = 'hub-fixture-stream-held-v1';
export const positiveCommand = 'hub-fixture-stream-after-cancel-v1';
export const cancelledPrefix = 'held-stream prefix received before durable cancellation\n';
export const positiveStdout = 'fresh same-generation stdout\n';
export const positiveStderr = 'fresh same-generation stderr\n';

/** One authenticated stock client, explicitly held first channel and ordinary positive second. */
export async function startDesktopStockSshCancelPeer() {
    const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
        format: 'pem', type: 'pkcs1',
    });
    const parsed = utils.parseKey(key);
    assert.ok(!(parsed instanceof Error) && !Array.isArray(parsed));
    const fingerprint = 'SHA256:' + createHash('sha256').update(parsed.getPublicSSH())
        .digest('base64').replace(/=+$/, '');
    const username = 'engineer', password = 'fixture-' + randomBytes(24).toString('hex');
    const seen: string[] = [];
    let cancellationArmed = false;
    let cancelledChannelClosed = false;
    let positiveChannelClosed = false;
    let prefixSubmitted = false;
    let prefixWriteAcknowledged = false;
    let clients = 0, active = 0, ready = 0, accepted = 0, none = 0;
    let sessions = 0, activeChannels = 0, serverClosed = false, stopping = false;
    let observedFailure: string | undefined;
    let permitsEarlyEnd = false;
    const fail = (phase: string) => { observedFailure ??= phase; };
    const config = { hostKeys: [key], readyTimeout: 10000 };
    const server = new Server(config, (client, info) => {
        clients++;
        active++;
        if (clients !== 1 || info.ip !== '127.0.0.1' || stopping) fail('peer-admission');
        client.on('error', () => fail('peer-client'));
        client.on('close', () => {
            active--;
            if (active < 0 || activeChannels !== 0 || !permitsEarlyEnd) fail('peer-client-close');
        });
        client.on('authentication', (context) => {
            if (!observedFailure && !stopping && context.method === 'none' &&
                context.username === username && none++ === 0 && accepted === 0) {
                context.reject(['password']);
                return;
            }
            if (observedFailure || stopping || context.method !== 'password' ||
                context.username !== username || context.password !== password || accepted !== 0) {
                fail('peer-auth');
                context.reject(['password']);
                return;
            }
            accepted++;
            context.accept();
        });
        client.on('ready', () => {
            if (++ready !== 1 || accepted !== 1) fail('peer-ready');
        });
        client.on('session', (accept, reject) => {
            if (observedFailure || stopping || ready !== 1 || ++sessions > 2) {
                fail('peer-session');
                reject();
                return;
            }
            const session = accept();
            session.on('error', () => fail('peer-session-error'));
            let handled = false;
            session.on('exec', (admit, refuse, request) => {
                const command = request.command;
                const expected = seen.length === 0 ? cancellationCommand : positiveCommand;
                if (observedFailure || stopping || handled || command !== expected ||
                    seen.length >= 2 || activeChannels !== 0 ||
                    (command === positiveCommand && !cancelledChannelClosed)) {
                    fail('peer-command');
                    refuse?.();
                    return;
                }
                handled = true;
                seen.push(command);
                const channel = admit();
                if (!channel) {
                    fail('peer-channel');
                    return;
                }
                activeChannels++;
                let inputEnded = false, outputFinished = false, stderrFinished = false;
                let fixtureExitSubmitted = false;
                channel.on('end', () => { inputEnded = true; });
                channel.on('finish', () => { outputFinished = true; });
                channel.stderr.on('finish', () => { stderrFinished = true; });
                channel.on('data', (bytes: Buffer) => { if (bytes.length) fail('peer-input-refused'); });
                channel.on('close', () => {
                    if (--activeChannels !== 0) fail('peer-channel-count');
                    if (command === cancellationCommand) {
                        // Never sent exit/EOF for this channel. Only the actual stock client closes it.
                        if (!cancellationArmed || !prefixSubmitted || !prefixWriteAcknowledged ||
                            fixtureExitSubmitted || cancelledChannelClosed)
                            fail('peer-cancel-close');
                        cancelledChannelClosed = true;
                    } else {
                        if (!fixtureExitSubmitted || !inputEnded || !outputFinished || !stderrFinished ||
                            positiveChannelClosed) fail('peer-positive-close');
                        positiveChannelClosed = true;
                    }
                });
                channel.on('error', () => fail('peer-channel-error'));
                channel.stderr.on('error', () => fail('peer-stderr-error'));
                channel.resume();
                if (command === cancellationCommand) {
                    prefixSubmitted = true;
                    channel.write(cancelledPrefix, 'utf8', (error?: Error | null) => {
                        if (error) fail('peer-prefix-write');
                        else prefixWriteAcknowledged = true;
                    });
                    return; // Keep the real channel intentionally open; no exit, EOF or destroy.
                }
                channel.write(positiveStdout, 'utf8');
                channel.stderr.write(positiveStderr, 'utf8');
                fixtureExitSubmitted = true;
                channel.exit(0);
                channel.stderr.end(() => channel.end());
            });
            // This will never act as a general SSH service. Only the hard-pinned exec list is accepted.
            for (const event of ['pty', 'shell', 'sftp', 'subsystem', 'env', 'x11', 'signal',
                'window-change', 'auth-agent'] as const)
                session.on(event, (_accept: unknown, reject: unknown) => {
                    fail('peer-unexpected-session-request');
                    if (typeof reject === 'function') reject();
                });
        });
        client.on('request', (_accept, reject) => { fail('peer-forward-request'); reject?.(); });
        client.on('tcpip', (_accept, reject) => { fail('peer-forward-channel'); reject?.(); });
    });
    server.on('error', () => fail('peer-server'));
    server.on('close', () => { serverClosed = true; });
    const listening = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    await bounded(listening, 4000, 'peer-listen-timeout');
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string' && addr.address === '127.0.0.1' &&
        addr.family === 'IPv4' && Number.isSafeInteger(addr.port) && addr.port >= 1024);
    const options = { host: '127.0.0.1', port: addr.port, username, password, auth: 'password' as const };
    return {
        options,
        fingerprint,
        armCancellation() {
            assert.equal(observedFailure, undefined);
            assert.deepEqual(seen, [cancellationCommand]);
            assert.deepEqual([clients, accepted, active, activeChannels, prefixSubmitted,
                prefixWriteAcknowledged, cancellationArmed, cancelledChannelClosed],
                [1, 1, 1, 1, true, true, false, false]);
            cancellationArmed = true;
        },
        async waitForCancelledChannel() {
            const until = performance.now() + 3000;
            while (!cancelledChannelClosed && !observedFailure && performance.now() < until)
                await sleep(20);
            assert.equal(observedFailure, undefined);
            assert.deepEqual([cancelledChannelClosed, activeChannels, active], [true, 0, 1]);
        },
        async verify() {
            const until = performance.now() + 3000;
            while (!positiveChannelClosed && !observedFailure && performance.now() < until)
                await sleep(20);
            assert.equal(observedFailure, undefined);
            assert.deepEqual(seen, [cancellationCommand, positiveCommand]);
            assert.deepEqual([clients, accepted, ready, active, sessions, activeChannels,
                cancelledChannelClosed, positiveChannelClosed], [1, 1, 1, 1, 2, 0, true, true]);
            permitsEarlyEnd = true;
            return { firstClosedByStockWithoutFixtureExit: true, secondClosedOrdinarily: true,
                closedSessions: sessions, heldPrefixSHA256: digest(cancelledPrefix),
                secondStdoutSHA256: digest(positiveStdout), secondStderrSHA256: digest(positiveStderr) };
        },
        async close(requireVerified: boolean) {
            assert.equal(stopping, false);
            stopping = true;
            if (!requireVerified) permitsEarlyEnd = true;
            const stopBy = performance.now() + 5000;
            await bounded(new Promise<void>((resolve, reject) => server.close((err?: Error) => {
                if (err) reject(err);
                else resolve();
            })), 5000, 'peer-ordinary-close-timeout');
            // SSH2 emits its Client close independently of the listener close callback.
            while ((!serverClosed || active || activeChannels) && performance.now() < stopBy)
                await sleep(10);
            assert.ok(serverClosed && active === 0 && activeChannels === 0);
            const sockets = await bounded(new Promise<number>((resolve, reject) => {
                server.getConnections((err, count) => err ? reject(err) : resolve(count));
            }), Math.max(1, Math.ceil(stopBy - performance.now())), 'peer-socket-census-timeout');
            assert.equal(sockets, 0);
            if (requireVerified) assert.equal(observedFailure, undefined);
            return { closed: true, activeClients: active, activeChannels, activeSockets: sockets, accepted, clients };
        },
    };
}
