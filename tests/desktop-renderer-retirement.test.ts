import assert from 'node:assert/strict';
import test from 'node:test';
import { DesktopConnectionAttempts } from '../electron/connection-attempts';
import { ConnectionFailure } from '../shared/connection';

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
