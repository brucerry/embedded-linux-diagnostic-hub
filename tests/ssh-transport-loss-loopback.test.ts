import a from 'node:assert/strict';
import test from 'node:test';
import { DeviceMonitor } from '../backend/ssh/monitor';
import { DesktopConnectionAttempts } from '../electron/connection-attempts';
import { SshStreamClient } from '../src/features/automation/capture/ssh-stream-client';
import {
    openOwnedRearmPeer,
    oldCommand,
    newCommand,
} from './fixtures/ssh-transport-loss-owned-peer';

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
        resolve = done;
    });
    return { promise, resolve };
}

test('live link loss keeps old owner through a premature rearm attempt, then a fresh command runs once', async () => {
    const peer = await openOwnedRearmPeer(),
        lost = deferred(),
        release = deferred();
    const monitor = new DeviceMonitor(() => lost.resolve());
    const attempts = new DesktopConnectionAttempts(monitor);
    const options = {
        host: peer.descriptor.host,
        port: peer.descriptor.port,
        username: 'engineer',
        auth: 'password' as const,
        password: 'device-test-password',
    };
    const start = (signal: AbortSignal) =>
        monitor.configure(
            options,
            async (key) => key === peer.descriptor.fingerprint,
            undefined,
            signal,
        );
    const bytes: number[] = [];
    let finishedOld = false;
    try {
        await attempts.connect('c'.repeat(32), start);
        const oldGeneration = monitor.automationConnection;
        const client = new SshStreamClient(async (r) => {
            const reply = await monitor.automationStream(r);
            if (r.action === 'read' && (reply as { type?: unknown }).type === 'end')
                await release.promise;
            return reply;
        }, 'local-client');
        const old = client.execute(
            {
                id: 'owned-loopback-old-0001',
                connection: oldGeneration,
                command: oldCommand,
                timeoutMs: 10000,
            },
            {
                append: async () => a.fail('stalled command returned bytes'),
                flush: async () => {},
                rejectObservation: () => a.fail('lost raw capture'),
            },
            new AbortController().signal,
        );
        void old.then(
            () => {
                finishedOld = true;
            },
            () => {},
        );
        await peer.dropStalledCommand();
        await lost.promise;
        a.equal(monitor.automationConnection, '');
        a.equal(finishedOld, false);
        a.throws(() => attempts.connect('d'.repeat(32), start), /still saving its result/);
        a.equal(finishedOld, false);
        release.resolve();
        a.equal((await old).completion, 'transport-error');
        await client.finalize();
        await attempts.connect('e'.repeat(32), start);
        const newGeneration = monitor.automationConnection;
        a.notEqual(newGeneration, oldGeneration);
        a.ok(newGeneration);
        const fresh = new SshStreamClient((r) => monitor.automationStream(r), 'local-client');
        const result = await fresh.execute(
            {
                id: 'owned-loopback-new-0001',
                connection: newGeneration,
                command: newCommand,
                timeoutMs: 10000,
            },
            {
                append: async (b) => {
                    bytes.push(...b);
                },
                flush: async () => {},
                rejectObservation: () => a.fail('lost recovered capture'),
            },
            new AbortController().signal,
        );
        a.equal(result.completion, 'exit');
        a.equal(result.exitCode, 0);
        a.deepEqual(bytes, [...Array(64).fill(65), ...Array(32).fill(66)]);
        await fresh.finalize();
        monitor.clear();
        a.equal((await peer.evidence()).recoveredExecutions, 1);
    } finally {
        release.resolve();
        monitor.clear();
        await monitor.joinCleanup();
        await peer.close();
    }
});
