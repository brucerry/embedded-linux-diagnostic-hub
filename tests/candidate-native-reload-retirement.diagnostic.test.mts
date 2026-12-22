import assert from 'node:assert/strict';
import test from 'node:test';
import { assertNativeReloadReplacement } from './fixtures/memory-product-native-ssh-ui';
import type { ProductTargetSnapshot } from './fixtures/memory-product-gateway-target';

const zero = (names: string[]) => Object.fromEntries(names.map((name) => [name, 0]));
const main = () => ({
    sshHasResources: true,
    ssh: {
        connected: true,
        collecting: false,
        connections: [{ current: true }],
        terminals: [],
        terminal: null,
        ...zero(['pendingOperations', 'independentExecution', 'consoleActor', 'clockRead']),
        streams: zero([
            'currentStates',
            'retiringStates',
            'producers',
            'readers',
            'pendingAcks',
            'pendingDataBytes',
            'shutdownWaiters',
        ]),
        execSlots: { active: 0, queued: 0 },
    },
    capture: { owners: zero(['writer', 'reader', 'pin', 'export', 'rpc', 'cleanup']) },
});
const target = () =>
    ({
        owners: {
            clients: 1,
            channels: 0,
            pumps: 0,
            pendingOpen: 0,
            pendingWriteCallbacks: 0,
            delays: 0,
            outputGates: 0,
        },
        events: [
            { sequence: 10, type: 'client-ready', at: 1 },
            { sequence: 11, type: 'client-close', at: 2 },
            { sequence: 12, type: 'client-ready', at: 3 },
        ],
    }) as ProductTargetSnapshot;
test('replacement requires new generation and old main/target retirement, not just a connected label', () => {
    const check = (a: string, b: string, snapshot: unknown, t: ProductTargetSnapshot, seq = 10) =>
        assertNativeReloadReplacement(a, b, snapshot, t, seq);
    const good = check('old', 'new', main(), target());
    assert.equal(good.targetEvents.length, 2);
    assert.throws(() => check('old', 'old', main(), target()));
    assert.throws(() => check('old', 'new', main(), target(), 11));
    const remaining = main();
    remaining.ssh.connections.push({ current: false });
    assert.throws(() => check('old', 'new', remaining, target()));
    const stale = main();
    stale.ssh.connections[0].current = false;
    assert.throws(() => check('old', 'new', stale, target()));
    const targetRemaining = target();
    targetRemaining.owners.clients = 2;
    assert.throws(() => check('old', 'new', main(), targetRemaining));
    const channel = target();
    channel.owners.channels = 1;
    assert.throws(() => check('old', 'new', main(), channel));
    const absent = target();
    absent.events = absent.events.filter((event) => event.type !== 'client-close');
    assert.throws(() => check('old', 'new', main(), absent));
});
