import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import ssh2 from 'ssh2';
const { Server, utils } = ssh2;
import type { Snapshot } from '../../shared/types';
import { shippingGatewayProbePlan } from './shipping-gateway-probes.ts';

const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

function bounded<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
    let timer: NodeJS.Timeout;
    return Promise.race([work, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error(label)), ms);
    })]).finally(() => clearTimeout(timer));
}

/** One authenticated desktop connection to a synthetic peer; no shell execution. */
export async function startDesktopStockSshPeer() {
    const plan = shippingGatewayProbePlan();
    const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
        format: 'pem', type: 'pkcs1',
    });
    const parsed = utils.parseKey(key);
    assert.ok(!(parsed instanceof Error) && !Array.isArray(parsed));
    const fingerprint = 'SHA256:' + createHash('sha256').update(parsed.getPublicSSH())
        .digest('base64').replace(/=+$/, '');
    const username = 'engineer', password = 'fixture-' + randomBytes(24).toString('hex');
    const seen = new Set<string>();
    const emitted = new Map<string, { stdoutSHA256: string; stderrSHA256: string; exitCode: number }>();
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
            if (observedFailure || stopping || ready !== 1 || ++sessions > plan.commands.length) {
                fail('peer-session');
                reject();
                return;
            }
            const session = accept();
            session.on('error', () => fail('peer-session-error'));
            let handled = false;
            session.on('exec', (admit, refuse, request) => {
                const reply = plan.reply(request.command);
                if (observedFailure || stopping || handled || !reply || seen.has(reply.id) ||
                    activeChannels >= 8) {
                    fail('peer-command');
                    refuse?.();
                    return;
                }
                handled = true;
                seen.add(reply.id);
                const channel = admit();
                if (!channel) {
                    fail('peer-channel');
                    return;
                }
                activeChannels++;
                let inputEnded = false, outputFinished = false, stderrFinished = false;
                channel.on('end', () => { inputEnded = true; });
                channel.on('finish', () => { outputFinished = true; });
                channel.stderr.on('finish', () => { stderrFinished = true; });
                channel.on('data', (bytes: Buffer) => { if (bytes.length) fail('peer-input-refused'); });
                channel.on('close', () => {
                    if (--activeChannels < 0 || !inputEnded || !outputFinished || !stderrFinished)
                        fail('peer-channel-close');
                });
                channel.on('error', () => fail('peer-channel-error'));
                channel.stderr.on('error', () => fail('peer-stderr-error'));
                channel.resume();
                if (reply.stdout) channel.write(reply.stdout, 'utf8');
                if (reply.stderr) channel.stderr.write(reply.stderr, 'utf8');
                emitted.set(reply.id, { stdoutSHA256: digest(reply.stdout),
                    stderrSHA256: digest(reply.stderr), exitCode: reply.exitCode });
                channel.exit(reply.exitCode);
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
        verify(snapshot: Snapshot) {
            assert.equal(observedFailure, undefined);
            assert.deepEqual([clients, accepted, ready, active, sessions],
                [1, 1, 1, 1, plan.commands.length]);
            assert.deepEqual([snapshot.schemaVersion, snapshot.mode, snapshot.endpoint, snapshot.username],
                [1, 'ssh', options.host + ':' + options.port, username]);
            assert.equal(snapshot.results.length, plan.expectedProbes.length);
            assert.deepEqual(snapshot.results.map((row) => ({
                id: row.id, status: row.status, exitCode: row.exitCode,
                stdoutSHA256: digest(row.stdout), stderrSHA256: digest(row.stderr),
            })), plan.expectedProbes);
            assert.ok(snapshot.results.every((row) => row.truncated === false));
            assert.equal(seen.size, plan.commands.length);
            assert.equal(emitted.size, plan.commands.length);
            for (const row of plan.commands) {
                assert.deepEqual(emitted.get(row.id), { stdoutSHA256: digest(row.stdout),
                    stderrSHA256: digest(row.stderr), exitCode: row.exitCode });
            }
            permitsEarlyEnd = true;
            return { probeCount: snapshot.results.length, commandCount: seen.size,
                planSHA256: plan.identity, resultsSHA256: digest(JSON.stringify(
                    snapshot.results.map((row) => [row.id, row.status, row.exitCode,
                        digest(row.stdout), digest(row.stderr)])) + '\n') };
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
