import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { shippingSshMemory } from './fixtures/shipping-gateway-ssh-memory.ts';
import { createShippingGatewaySshFixture } from './fixtures/shipping-gateway-ssh.ts';

for (const kind of ['wrong-pty', 'duplicate-pty', 'shell-before-pty', 'subsystem']) {
    test(kind + ' is fail-closed before acquiring a native shell owner', async () => {
        const model = shippingSshMemory();
        let refused = 0,
            started = 0;
        const fixture = createShippingGatewaySshFixture(
            model.credentials,
            model.ports,
            false,
            'stock-browser-with-clock',
            {
                authorizeDisconnect() {
                    assert.fail('unexpected release');
                },
                async start() {
                    started++;
                },
            },
        );
        await fixture.start();
        model.discover();
        const client = model.authenticate();
        const session = new EventEmitter();
        const deny = () => {
            refused++;
        };
        client.emit('session', () => session, deny);
        const pty = { term: 'xterm-256color', cols: 80, rows: 24 };
        const allow = () => {};
        if (kind === 'wrong-pty') session.emit('pty', allow, deny, { ...pty, cols: 81 });
        if (kind === 'duplicate-pty') {
            session.emit('pty', allow, deny, pty);
            assert.equal(fixture.snapshot().failed, false);
            session.emit('pty', allow, deny, pty);
        }
        if (kind === 'shell-before-pty') session.emit('shell', allow, deny);
        if (kind === 'subsystem') session.emit('subsystem', allow, deny, { name: 'sftp' });
        assert.equal(refused, 1);
        assert.equal(started, 0);
        await assert.rejects(fixture.failure);
        await fixture.close();
        await fixture.closed;
        assert.throws(() => fixture.verifyComplete());
    });
}
