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
        terminals: [
            {
                channel: 1,
                listeners: 5,
                cleanupClosed: false,
                ...zero([
                    'opening',
                    'writeCallbacks',
                    'inputBytes',
                    'pendingAcks',
                    'pendingAckBytes',
                    'timers',
                    'closing',
                ]),
            },
        ],
        terminal: { present: true, pendingInput: false },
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
            channels: 1,
            pumps: 0,
            pendingOpen: 0,
            pendingWriteCallbacks: 0,
            delays: 0,
            outputGates: 0,
        },
        totals: { openedChannels: 2, closedChannels: 1 },
        events: [
            { sequence: 10, type: 'shell-open', channel: 1, at: 1 },
            { sequence: 11, type: 'channel-close', channel: 1, at: 2 },
            { sequence: 12, type: 'client-close', at: 3 },
            { sequence: 13, type: 'client-ready', at: 4 },
            { sequence: 14, type: 'shell-open', channel: 2, at: 5 },
        ],
    }) as ProductTargetSnapshot;
const previous = () =>
    ({
        ...target(),
        totals: { openedChannels: 1, closedChannels: 0 },
        events: [{ sequence: 10, type: 'shell-open', channel: 1, at: 1 }],
    }) as ProductTargetSnapshot;
test('replacement requires new generation and old main/target retirement, not just a connected label', () => {
    const check = (
        a: string,
        b: string,
        snapshot: unknown,
        t: ProductTargetSnapshot,
        before = previous(),
    ) => assertNativeReloadReplacement(a, b, snapshot, t, before);
    const good = check('old', 'new', main(), target());
    assert.equal(good.targetEvents.length, 4);
    assert.throws(() => check('old', 'old', main(), target()));
    assert.throws(() => check('old', 'new', main(), target(), { ...previous(), events: [] }));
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
    channel.owners.channels = 2;
    assert.throws(() => check('old', 'new', main(), channel));
    const staleTerminal = main();
    staleTerminal.ssh.terminals.push({ ...staleTerminal.ssh.terminals[0] });
    assert.throws(() => check('old', 'new', staleTerminal, target()));
    const wrong = target();
    wrong.events[4].channel = 1;
    assert.throws(() => check('old', 'new', main(), wrong));
    const oldUnclosed = target();
    oldUnclosed.events = oldUnclosed.events.filter((event) => event.type !== 'channel-close');
    assert.throws(() => check('old', 'new', main(), oldUnclosed));
    const absent = target();
    absent.events = absent.events.filter((event) => event.type !== 'client-close');
    assert.throws(() => check('old', 'new', main(), absent));
});
