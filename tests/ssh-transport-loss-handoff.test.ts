import a from 'node:assert/strict';
import test from 'node:test';
import { SshStreamHost } from '../backend/ssh/stream-host';
import { SshStreamClient } from '../src/features/automation/capture/ssh-stream-client';
import type { StreamedCommandCapture } from '../shared/automation-stream';

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
        resolve = done;
    });
    return { promise, resolve };
}

const old = {
    id: 'owned-test-run-123456',
    connection: 'synthetic-generation-0001',
    command: 'fixture-only',
    timeoutMs: 1000,
};
const closeResult = (completion: 'transport-error' | 'cancelled'): StreamedCommandCapture => ({
    stdout: '',
    stderr: '',
    exitCode: null,
    completion,
    truncated: false,
    chunks: [],
    previewClipped: false,
});

for (const haveBytes of [false, true]) {
    test(
        'transport loss lets the exact owner seal ' +
            (haveBytes ? 'acknowledged bytes' : 'empty capture'),
        async () => {
            const socket = deferred(),
                read = deferred(),
                stored = deferred();
            let cancelled = 0,
                runs = 0;
            const host = new SshStreamHost(
                async (_request, sink, complete, finalized) => {
                    runs++;
                    await socket.promise;
                    if (haveBytes)
                        await sink.append(
                            new Uint8Array([65]),
                            '2026-12-06T00:00:00.000Z',
                            'stdout',
                        );
                    complete(closeResult('transport-error'));
                    await finalized;
                },
                () => {
                    cancelled++;
                    socket.resolve();
                },
            );
            const first = (await host.dispatch({ protocol: 1, action: 'capabilities' })) as {
                epoch: string;
            };
            const client = new SshStreamClient(async (r) => {
                if (r.action === 'read') read.resolve();
                return host.dispatch(r);
            }, 'local-client');
            const aborter = new AbortController(),
                output: number[] = [];
            const outcome = client.execute(
                old,
                {
                    append: async (b) => {
                        output.push(...b);
                        stored.resolve();
                    },
                    flush: async () => {},
                    rejectObservation: () => a.fail('owned observation lost'),
                },
                aborter.signal,
            );
            await read.promise;
            host.transportLost(old.connection);
            aborter.abort();
            const fresh = (await host.dispatch({ protocol: 1, action: 'capabilities' })) as {
                epoch: string;
            };
            a.notEqual(fresh.epoch, first.epoch);
            await a.rejects(
                host.dispatch({ protocol: 1, action: 'start', epoch: first.epoch, request: old }),
                /generation changed/,
            );
            await a.rejects(
                host.dispatch({ protocol: 1, action: 'start', epoch: fresh.epoch, request: old }),
                /owned SSH capture/,
            );
            await a.rejects(
                host.dispatch({
                    protocol: 1,
                    action: 'read',
                    id: old.id,
                    connection: old.connection,
                    capability: '0'.repeat(64),
                }),
                /invalid or stale/,
            );
            socket.resolve();
            if (haveBytes) await stored.promise;
            a.equal((await outcome).completion, 'transport-error');
            a.deepEqual(output, haveBytes ? [65] : []);
            await client.finalize();
            a.equal(cancelled, 0);
            a.equal(runs, 1);
            a.equal(host.ownershipSnapshot.producers, 0);
            await host.shutdown();
        },
    );
}
test('explicit Cancel before transport loss keeps its genuine cancellation outcome', async () => {
    const cancelled = deferred(),
        read = deferred();
    const host = new SshStreamHost(
        async (_request, _sink, complete, finalized) => {
            await cancelled.promise;
            complete(closeResult('cancelled'));
            await finalized;
        },
        () => cancelled.resolve(),
    );
    const controller = new AbortController();
    const client = new SshStreamClient(async (r) => {
        if (r.action === 'read') read.resolve();
        return host.dispatch(r);
    }, 'local-client');
    const outcome = client.execute(
        old,
        { append: async () => {}, flush: async () => {}, rejectObservation: () => a.fail() },
        controller.signal,
    );
    await read.promise;
    controller.abort();
    host.transportLost(old.connection);
    a.equal((await outcome).completion, 'cancelled');
    await client.finalize();
    await host.shutdown();
});

for (const hardShutdown of [false, true]) {
    test(
        hardShutdown
            ? 'explicit shutdown joins a pending transport-loss owner'
            : 'abandoned old owner expires at the bounded grace period',
        async (t) => {
            const stop = deferred();
            let callbacks = 0;
            const host = new SshStreamHost(
                async (_r, _s, complete, finalized) => {
                    await stop.promise;
                    complete(closeResult('transport-error'));
                    await finalized;
                },
                () => {
                    callbacks++;
                    stop.resolve();
                },
            );
            const { epoch } = (await host.dispatch({ protocol: 1, action: 'capabilities' })) as {
                epoch: string;
            };
            const owner = (await host.dispatch({
                protocol: 1,
                action: 'start',
                epoch,
                request: old,
            })) as { capability: string };
            const identity = {
                protocol: 1,
                action: 'read',
                id: old.id,
                connection: old.connection,
                capability: owner.capability,
            };
            const pending = host.dispatch(identity);
            const invalid = a.rejects(pending, /connection changed/);
            if (!hardShutdown) t.mock.timers.enable({ apis: ['setTimeout'] });
            host.transportLost(old.connection);
            a.equal(host.transportLossPending, true);
            if (hardShutdown) await host.shutdown();
            else {
                t.mock.timers.tick(14_999);
                a.equal(host.transportLossPending, true);
                t.mock.timers.tick(1);
            }
            await invalid;
            a.equal(host.transportLossPending, false);
            a.equal(callbacks, 1);
            await a.rejects(host.dispatch(identity), /invalid or stale/);
            await host.shutdown();
            a.equal(host.ownershipSnapshot.producers, 0);
        },
    );
}
test('post-loss receiver flush failure never acknowledges or claims raw bytes', async () => {
    const socket = deferred(),
        read = deferred();
    const host = new SshStreamHost(
        async (_r, sink, done, finalized) => {
            await socket.promise;
            try {
                await sink.append(new Uint8Array([77]), '2026-12-06T00:00:00.000Z', 'stdout');
            } catch {}
            done(closeResult('transport-error'));
            await finalized;
        },
        () => socket.resolve(),
    );
    const events: string[] = [];
    const client = new SshStreamClient(async (r) => {
        events.push(r.action);
        if (r.action === 'read') read.resolve();
        return host.dispatch(r);
    }, 'local-client');
    const ctl = new AbortController();
    const result = client.execute(
        old,
        {
            append: async () => {},
            flush: async () => {
                throw Error('fixture write failed');
            },
            rejectObservation: (_bytes, e) => {
                events.push(e.message);
            },
        },
        ctl.signal,
    );
    const rejected = a.rejects(result, /fixture write failed/);
    await read.promise;
    host.transportLost(old.connection);
    ctl.abort();
    socket.resolve();
    await rejected;
    a.ok(!events.includes('ack'));
    a.ok(events.includes('SSH observation delivery was interrupted.'));
    await host.shutdown();
    a.equal(host.ownershipSnapshot.producers, 0);
});
