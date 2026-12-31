import test from 'node:test';
import assert from 'node:assert/strict';
import { DeviceMonitor } from '../backend/ssh/monitor';
import { SshSession } from '../backend/ssh/session';
import { deferred, until } from './fixtures/serial-capture';
import { shippingTarget } from './fixtures/shipping-target';

test('Explicit desktop disconnect waits for channel close before retiring the captured client', async () => {
    const session = new SshSession();
    const channel = deferred(),
        transport = deferred();
    const events: string[] = [];
    const original = {
        destroy() {
            events.push('destroy');
        },
        owners: { join: () => transport.promise },
    };
    const terminal = {
        close: () => {
            events.push('channel-close');
        },
        join: () => channel.promise,
    };
    Object.assign(session, {
        client: original,
        ready: true,
        options: {},
        terminals: new Set([terminal]),
    });
    const closed = session.disconnectDesktop();
    assert.equal(session.disconnectDesktop(), closed);
    assert.equal(session.isConnected, false);
    assert.throws(() => session.assertCanReplaceConnection(), /Wait for the terminal/);
    await Promise.resolve();
    assert.deepEqual(events, ['channel-close']);
    channel.resolve();
    await until(() => events.includes('destroy'));
    assert.throws(() => session.assertCanReplaceConnection(), /Wait for the terminal/);
    transport.resolve();
    await closed;
    assert.deepEqual(events, ['channel-close', 'destroy']);
    session.assertCanReplaceConnection();
});

test('A rejected desktop channel close signals disconnection and waits for the transport', async () => {
    const transport = deferred();
    const events: string[] = [];
    const session = new SshSession(() => {
        assert.equal(session.isConnected, false);
        events.push('disconnected');
    });
    const terminal = {
        close: () => {
            assert.equal(session.disconnectDesktop(), closed);
        },
        join: async () => {
            throw Error('channel failed');
        },
    };
    Object.assign(session, {
        client: {
            destroy() {
                events.push('destroy');
            },
            owners: {
                join: () => {
                    events.push('join');
                    return transport.promise;
                },
            },
        },
        options: {},
        ready: true,
        terminal,
        terminals: new Set([terminal]),
    });
    const closed = session.disconnectDesktop();
    const failed = assert.rejects(closed, /channel failed/);
    await until(() => events.includes('join'));
    assert.deepEqual(events, ['disconnected', 'destroy', 'join']);
    assert.equal(session.disconnectDesktop(), closed);
    assert.throws(() => session.assertCanReplaceConnection(), /Wait for the terminal/);
    transport.resolve();
    await failed;
    assert.equal(session.isConnected, false);
    session.assertCanReplaceConnection();
});

test('A desktop channel timeout still waits for transport closure', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const transport = deferred(),
        joining = deferred(),
        channel = deferred();
    const session = new SshSession();
    const terminal = { close() {}, join: () => channel.promise };
    Object.assign(session, {
        client: {
            destroy() {},
            owners: {
                join: () => {
                    joining.resolve();
                    return transport.promise;
                },
            },
        },
        terminals: new Set([terminal]),
    });
    const closed = session.disconnectDesktop();
    const failed = assert.rejects(closed, /retirement was not acknowledged/);
    await Promise.resolve();
    t.mock.timers.tick(30000);
    await joining.promise;
    assert.equal(session.disconnectDesktop(), closed);
    assert.throws(() => session.assertCanReplaceConnection(), /Wait for the terminal/);
    channel.resolve();
    transport.resolve();
    await failed;
    session.assertCanReplaceConnection();
});

test('Unverified desktop ownership retains the reservation and all cleanup errors', async () => {
    const failures = [Error('channel'), Error('destroy'), Error('owner')];
    let notified = 0;
    const session = new SshSession(() => {
        notified++;
    });
    const terminal = {
        close() {
            throw failures[0];
        },
    };
    Object.assign(session, {
        client: {
            destroy() {
                throw failures[1];
            },
            owners: {
                join: async () => {
                    throw failures[2];
                },
            },
        },
        terminal,
        terminals: new Set([terminal]),
    });
    const closed = session.disconnectDesktop();
    await assert.rejects(closed, (error) => {
        assert.ok(error instanceof AggregateError);
        assert.deepEqual(error.errors, failures);
        return true;
    });
    assert.equal(notified, 1);
    assert.equal(session.disconnectDesktop(), closed);
    assert.throws(() => session.assertCanReplaceConnection(), /Wait for the terminal/);
});

test('A desktop manual shell closes on the wire before transport exit and the next session can reconnect', async () => {
    const target = await shippingTarget();
    const monitor = new DeviceMonitor();
    try {
        for (let i = 0; i < 2; i++) {
            await monitor.configure(target.options, async (key) => key === target.pinned);
            const id = 'user-terminal-channel-' + i;
            const sent = target.snapshot().totals.shellCommands;
            await monitor.openTerminal({ id, cols: 80, rows: 24 }, (e) => {
                if (e.type === 'data') monitor.getTerminal(id).acknowledge(e.sequence);
            });
            await monitor
                .getTerminal(id)
                .write(Buffer.from('native-ssh-ui-manual\r').toString('base64'));
            await until(() => target.snapshot().totals.shellCommands === sent + 1);
            await monitor.disconnectDesktop();
            await until(() => Object.values(target.snapshot().owners).every((v) => v === 0));
            assert.equal(monitor.hasResources, false);
            const events = target.snapshot().events;
            const last = (type: string) => events.filter((e) => e.type === type).at(-1)!.sequence;
            assert.ok(last('shell-open') < last('channel-close'));
            assert.ok(last('channel-close') < last('client-close'));
            monitor.assertCanReplaceConnection();
        }
    } finally {
        monitor.clear();
        await target.close();
    }
});
