import { generateKeyPairSync } from 'node:crypto';
import { Server, utils, type Session, type ServerChannel } from 'ssh2';
import { fingerprint } from '/home/conrad/.hub-v060-triad.gulMoXjO/final-evidence-gate-audit.R75FiuzH/src/backend/ssh/session';
import { createGateway } from '/home/conrad/.hub-v060-triad.gulMoXjO/final-evidence-gate-audit.R75FiuzH/src/gateway/server';
import { probes } from '/home/conrad/.hub-v060-triad.gulMoXjO/final-evidence-gate-audit.R75FiuzH/src/shared/diagnostics/probes';
import { demoSnapshot } from '/home/conrad/.hub-v060-triad.gulMoXjO/final-evidence-gate-audit.R75FiuzH/src/tests/fixtures/snapshots';
import { attachTerminalFixture, terminalFixtureState } from '/home/conrad/.hub-v060-triad.gulMoXjO/final-evidence-gate-audit.R75FiuzH/src/tests/fixtures/terminal';
import { DEVICE_CLOCK_COMMAND } from '/home/conrad/.hub-v060-triad.gulMoXjO/final-evidence-gate-audit.R75FiuzH/src/shared/diagnostics/device-clock';
import { clockOutput } from '/home/conrad/.hub-v060-triad.gulMoXjO/final-evidence-gate-audit.R75FiuzH/src/tests/fixtures/device-clock';

export async function gatewayFixture(
    idleMs?: number,
    options: {
        attachShell?: (session: Session) => void;
        probeDelayMs?: number;
        authenticationDelayMs?: number;
        probeOutput?: { stdout: string; stderr: string };
        origin?: string;
        exec?: (command: string, channel: ServerChannel) => boolean;
    } = {},
) {
    const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
        format: 'pem',
        type: 'pkcs1',
    });
    const parsed = utils.parseKey(key);
    if (parsed instanceof Error || Array.isArray(parsed)) throw new Error('Invalid test key.');
    const pinned = fingerprint(parsed.getPublicSSH());
    const clientKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    const allowedKey = utils.parseKey(clientKey.export({ format: 'pem', type: 'pkcs1' }));
    if (allowedKey instanceof Error || Array.isArray(allowedKey))
        throw new Error('Invalid client key.');
    const passphrase = 'fixture-key-passphrase';
    const privateKey = clientKey
        .export({ format: 'pem', type: 'pkcs1', cipher: 'aes-256-cbc', passphrase })
        .toString();
    const data = demoSnapshot();
    let authentications = 0;
    let connectedSessions = 0;
    let probeExecutions = 0;
    const clock = {
        output: clockOutput(),
        stderr: '',
        exitCode: 0,
        delayMs: 0,
        stall: false,
        calls: 0,
        active: 0,
        closed: 0,
    };
    const terminal = terminalFixtureState();
    const peers = new Set<Parameters<NonNullable<ConstructorParameters<typeof Server>[1]>>[0]>();
    const sshServer = new Server({ hostKeys: [key] }, (client) => {
        peers.add(client);
        client.once('close', () => peers.delete(client));
        let connected = false;
        client.on('ready', () => {
            connected = true;
            connectedSessions++;
        });
        client.on('close', () => {
            if (connected) connectedSessions--;
        });
        client.on('error', () => {});
        client.on('authentication', (auth) => {
            authentications++;
            const finish = () => {
                if (
                    auth.method === 'password' &&
                    auth.username === 'engineer' &&
                    auth.password === 'device-test-password'
                )
                    auth.accept();
                else if (
                    auth.method === 'publickey' &&
                    auth.username === 'engineer' &&
                    auth.key.data.equals(allowedKey.getPublicSSH()) &&
                    (!auth.signature ||
                        (auth.blob && allowedKey.verify(auth.blob, auth.signature, auth.hashAlgo)))
                )
                    auth.accept();
                else auth.reject();
            };
            if (options.authenticationDelayMs) {
                const timer = setTimeout(finish, options.authenticationDelayMs);
                client.once('close', () => clearTimeout(timer));
            } else finish();
        });
        client.on('ready', () =>
            client.on('session', (accept) => {
                const session = accept();
                if (options.attachShell) options.attachShell(session);
                else attachTerminalFixture(session, terminal);
                session.on('exec', (acceptExec, _reject, info) => {
                    const channel = acceptExec();
                    if (options.exec?.(info.command, channel)) return;
                    if (info.command.endsWith(DEVICE_CLOCK_COMMAND)) {
                        channel.resume();
                        channel.on('end', () => channel.close());
                        clock.calls++;
                        clock.active++;
                        channel.on('close', () => {
                            clock.active--;
                            clock.closed++;
                        });
                        if (clock.stall) return;
                        const reply = {
                            output: clock.output,
                            stderr: clock.stderr,
                            exitCode: clock.exitCode,
                        };
                        const respondClock = () => {
                            if (channel.destroyed) return;
                            channel.write(reply.output);
                            channel.stderr.write(reply.stderr);
                            channel.exit(reply.exitCode);
                            channel.end();
                            channel.close();
                        };
                        if (clock.delayMs) setTimeout(respondClock, clock.delayMs);
                        else respondClock();
                        return;
                    }
                    probeExecutions++;
                    const probe = probes.find((item) => info.command.endsWith(item.command));
                    const result = data.results.find((item) => item.id === probe?.id);
                    const respond = () => {
                        if (result) {
                            channel.write(options.probeOutput?.stdout ?? result.stdout);
                            channel.stderr.write(options.probeOutput?.stderr ?? result.stderr);
                            channel.exit(result.exitCode ?? 1);
                        } else channel.exit(127);
                        channel.end();
                    };
                    if (options.probeDelayMs) setTimeout(respond, options.probeDelayMs);
                    else respond();
                });
            }),
        );
    });
    await new Promise<void>((resolve) => sshServer.listen(0, '127.0.0.1', resolve));
    const sshPort = (sshServer.address() as { port: number }).port;
    const token = 'test-gateway-token-32-characters-minimum';
    const origins = [options.origin ?? process.env.HUB_TEST_ORIGIN ?? 'http://127.0.0.1:5173'];
    const targets = [{ host: '127.0.0.1', port: sshPort, fingerprint: pinned }];
    const gateway = createGateway({ token, origins, targets, idleMs });
    await new Promise<void>((resolve) => gateway.server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(gateway.server.address() as { port: number }).port}`;
    const request = async (
        route: string,
        method = 'GET',
        body?: unknown,
        extraHeaders: Record<string, string> = {},
    ) =>
        fetch(`${url}${route}`, {
            method,
            headers: {
                Origin: origins[0],
                Authorization: `Bearer ${token}`,
                ...(body ? { 'Content-Type': 'application/json' } : {}),
                ...extraHeaders,
            },
            ...(body ? { body: JSON.stringify(body) } : {}),
        });
    return {
        get ownershipSnapshot() {
            return gateway.ownershipSnapshot;
        },
        dropOwnedSsh() {
            if (peers.size !== 1) throw Error("Need one isolated SSH connection.");
            for (const peer of peers) peer.end();
        },
        closeGateway: gateway.close,
        clock,
        terminal,
        token,
        privateKey,
        passphrase,
        pinned,
        url,
        options: {
            host: '127.0.0.1',
            port: sshPort,
            username: 'engineer',
            auth: 'password' as const,
            password: 'device-test-password',
            expectedFingerprint: pinned,
        },
        request,
        authentications: () => authentications,
        connectedSessions: () => connectedSessions,
        probeExecutions: () => probeExecutions,
        close: async () => {
            await gateway.close();
            await new Promise<void>((resolve) => sshServer.close(() => resolve()));
        },
    };
}
