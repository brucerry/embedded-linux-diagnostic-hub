import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { generateKeyPairSync } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import ssh2 from 'ssh2';
import { createNativeGatewayPtyOwner } from './fixtures/gateway-native-pty-channel.mjs';
const helper = fileURLToPath(new URL('./fixtures/gateway-linux-pty-owner.py', import.meta.url));
test(
    'real loopback SSH2 channel, native Linux PTY, early marker then passive channel retirement',
    { timeout: 6000 },
    async () => {
        const owner = createNativeGatewayPtyOwner(helper);
        let terminal;
        let peer,
            terminalPty = 0;
        const auth = 'one-local-test';
        const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
        const key = privateKey.export({ format: 'pem', type: 'pkcs1' });
        const pinned = ssh2.utils.parseKey(key).getPublicSSH();
        const server = new ssh2.Server({ hostKeys: [key] }, (connection) => {
            peer = connection;
            connection.on('authentication', (request) =>
                request.method === 'password' && request.password === auth
                    ? request.accept()
                    : request.reject(['password']),
            );
            connection.once('ready', () =>
                connection.once('session', (allow) => {
                    const session = allow();
                    session.once('pty', (accept, _reject, pty) => {
                        assert.equal(pty.term, 'xterm-256color');
                        assert.equal(pty.rows, 24);
                        assert.equal(pty.cols, 80);
                        terminalPty++;
                        accept();
                    });
                    session.once('shell', (accept) => {
                        terminal = owner.start(accept());
                    });
                }),
            );
        });
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        const client = new ssh2.Client();
        const clientClosed = once(client, 'close');
        const ready = once(client, 'ready');
        try {
            client.connect({
                host: '127.0.0.1',
                port: server.address().port,
                username: 'engineer',
                password: auth,
                hostVerifier: (key) => Buffer.isBuffer(key) && pinned.equals(key),
                readyTimeout: 2000,
            });
            await ready;
            const channel = await new Promise((resolve, reject) =>
                client.shell({ term: 'xterm-256color', rows: 24, cols: 80 }, (error, value) =>
                    error ? reject(error) : resolve(value),
                ),
            );
            const closed = once(channel, 'close');
            const [marker] = await once(channel, 'data');
            assert.equal(marker.toString(), 'HUB_OWNED_PTY_READY\r\n');
            assert.equal(terminalPty, 1);
            owner.authorizeDisconnect();
            assert.throws(() => owner.authorizeDisconnect());
            channel.destroy(); // Match shipping SshTerminal ordinary close path.
            await closed;
            await terminal;
        } finally {
            const peerClosed = peer ? once(peer, 'close') : Promise.resolve();
            client.end();
            await clientClosed;
            await peerClosed;
            await new Promise((resolve) => server.close(resolve));
        }
    },
);
