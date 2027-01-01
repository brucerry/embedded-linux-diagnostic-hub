import assert from 'node:assert/strict';
import test from 'node:test';
import { DesktopConnectionAttempts } from '../electron/connection-attempts';
import { ConnectionFailure } from '../shared/connection';
import { DeviceMonitor } from '../backend/ssh/monitor';
import { shippingTarget } from './fixtures/shipping-target';
import { until } from './fixtures/serial-capture';

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
        resolve = done;
    });
    return { promise, resolve };
}

const id = (n: number) => n.toString(16).padStart(32, '0');

test('renderer replacement joins established SSH before admitting a replacement connection', async () => {
    let disconnects = 0,
        joins = 0;
    const pending = deferred();
    const attempts = new DesktopConnectionAttempts({
        clear: () => {
            disconnects++;
        },
        async disconnectDesktop() {
            disconnects++;
        },
        joinCleanup: async () => {
            if (++joins === 2) await pending.promise;
        },
    });
    await attempts.retireRenderer();
    assert.equal(disconnects, 0);
    await attempts.connect(id(1), async () => {});
    const prior = attempts.snapshot!;
    const first = attempts.retireRenderer();
    const duplicate = attempts.retireRenderer();
    assert.equal(prior.controller.signal.aborted, true);
    assert.equal(attempts.busy, true);
    assert.throws(() => attempts.connect(id(2), async () => {}), ConnectionFailure);
    pending.resolve();
    await Promise.all([first, duplicate]);
    assert.equal(disconnects, 2); // preparation and one retirement
    assert.equal(joins, 2);
    await attempts.connect(id(2), async () => {});
    await attempts.cancel(id(1));
    assert.equal(attempts.snapshot!.controller.signal.aborted, false);
    await attempts.retireRenderer();
    assert.equal(attempts.snapshot, undefined);
});

test('a renderer lost mid-handshake cancels and drains the previous transport', async () => {
    const began = deferred();
    let joins = 0;
    const attempts = new DesktopConnectionAttempts({
        clear() {},
        async disconnectDesktop() {
            assert.fail('A pending handshake is cancelled immediately.');
        },
        async joinCleanup() {
            joins++;
        },
    });
    const connect = attempts.connect(
        id(1),
        (signal) =>
            new Promise<void>((_resolve, reject) => {
                signal.addEventListener(
                    'abort',
                    () => reject(new ConnectionFailure('cancelled', 'Renderer lost.')),
                    { once: true },
                );
                began.resolve();
            }),
    );
    await began.promise;
    const rejected = assert.rejects(connect, ConnectionFailure);
    await attempts.retireRenderer();
    await rejected;
    assert.equal(joins, 2);
    assert.equal(attempts.busy, false);
    assert.equal(attempts.snapshot, undefined);
});

test('failed renderer cleanup retains the attempt and blocks reconnection', async () => {
    let fail = false;
    const attempts = new DesktopConnectionAttempts({
        clear() {},
        async disconnectDesktop() {},
        async joinCleanup() {
            if (fail) throw Error('No close acknowledgement');
        },
    });
    await attempts.connect(id(1), async () => {});
    fail = true;
    await assert.rejects(attempts.retireRenderer());
    assert.equal(attempts.busy, true);
    assert.equal(attempts.snapshot?.id, id(1));
    assert.throws(() => attempts.connect(id(2), async () => {}), ConnectionFailure);
});

test('a lost renderer drains the established terminal before joining the remaining owners', async () => {
    const drain = deferred();
    const events: string[] = [];
    const attempts = new DesktopConnectionAttempts({
        clear: () => {
            events.push('clear');
        },
        async disconnectDesktop() {
            events.push('drain');
            await drain.promise;
            events.push('disconnected');
        },
        async joinCleanup() {
            events.push('join');
        },
    });
    await attempts.connect(id(1), async () => {});
    assert.deepEqual(events, ['clear', 'join']);
    const first = attempts.retireRenderer();
    const second = attempts.retireRenderer();
    try {
        await until(() => events.length > 2);
        assert.deepEqual(events.slice(2), ['drain']);
        assert.equal(attempts.busy, true);
        assert.throws(() => attempts.connect(id(2), async () => {}), ConnectionFailure);
    } finally {
        drain.resolve();
        await Promise.all([first, second]);
    }
    assert.deepEqual(events.slice(2), ['drain', 'disconnected', 'join']);
    assert.equal(attempts.snapshot, undefined);
});

test('failed renderer terminal drain still joins owners and does not admit a replacement', async () => {
    const error = Error('Missing terminal acknowledgement');
    let drains = 0,
        joins = 0;
    const attempts = new DesktopConnectionAttempts({
        clear() {},
        async disconnectDesktop() {
            drains++;
            throw error;
        },
        async joinCleanup() {
            joins++;
        },
    });
    await attempts.connect(id(1), async () => {});
    await assert.rejects(attempts.retireRenderer());
    await assert.rejects(attempts.retireRenderer());
    assert.equal(drains, 1);
    assert.equal(joins, 2);
    assert.equal(attempts.busy, true);
    assert.equal(attempts.snapshot?.id, id(1));
    assert.throws(() => attempts.connect(id(2), async () => {}), ConnectionFailure);
});

test('renderer reload keeps the original SSH transport until the real terminal acknowledges close', async () => {
    const target = await shippingTarget();
    const monitor = new DeviceMonitor();
    const attempts = new DesktopConnectionAttempts(monitor);
    try {
        for (let i = 1; i <= 2; i++) {
            const key = id(i);
            await attempts.connect(key, (signal) =>
                monitor.configure(
                    target.options,
                    async (value) => value === target.pinned,
                    undefined,
                    signal,
                ),
            );
            await monitor.openTerminal({ id: key, cols: 80, rows: 24 }, (e) => {
                if (e.type === 'data') monitor.getTerminal(key).acknowledge(e.sequence);
            });
            const terminal = monitor.getTerminal(key);
            const join = terminal.join.bind(terminal);
            const released = deferred();
            let acknowledged = false;
            terminal.join = async () => {
                await join();
                acknowledged = true;
                await released.promise;
            };
            const retiring = attempts.retireRenderer();
            try {
                await until(() => acknowledged || !monitor.hasResources);
                assert.equal(acknowledged, true);
                assert.equal(monitor.automationConnection, '');
                assert.equal(attempts.busy, true);
                const [original] = monitor.ownershipSnapshot.connections;
                assert.ok(original);
                assert.equal(original.current, false);
                assert.equal(original.transport, 1);
                assert.equal(original.channels, 0);
                assert.equal(target.connectedSessions(), 1);
            } finally {
                released.resolve();
                await retiring;
            }
            await until(() => Object.values(target.snapshot().owners).every((n) => n === 0));
            const row = target.quiescent();
            assert.equal(row.totals.closedChannels, i);
            assert.equal(monitor.hasResources, false);
        }
    } finally {
        monitor.clear();
        await monitor.joinCleanup();
        await target.close();
    }
});
