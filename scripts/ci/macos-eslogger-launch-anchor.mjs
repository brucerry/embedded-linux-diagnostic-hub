import assert from 'node:assert/strict';
import { closeSync, readSync, writeSync } from 'node:fs';

const ready = Number(process.env.HUB_MAC_ANCHOR_READY_FD);
const armed = Number(process.env.HUB_MAC_ANCHOR_ARMED_FD);
delete process.env.HUB_MAC_ANCHOR_READY_FD;
delete process.env.HUB_MAC_ANCHOR_ARMED_FD;
assert.ok(Number.isSafeInteger(ready) && ready > 2);
assert.ok(Number.isSafeInteger(armed) && armed > 2 && armed !== ready);

const original = console.log;
const launchMarker = JSON.stringify({ macBusyPhase: 'spawn' });
let launchSeen = false;

console.log = function (...args) {
    if (args.length === 1 && args[0] === launchMarker) {
        assert.equal(launchSeen, false, 'The Mac launch marker occurred more than once.');
        launchSeen = true;
        try {
            assert.equal(writeSync(ready, 'R'), 1, 'Cannot signal the Mac launch boundary.');
            const acknowledgement = Buffer.alloc(1);
            assert.equal(readSync(armed, acknowledgement), 1, 'The Mac observer did not arm.');
            assert.equal(acknowledgement[0], 65, 'Invalid Mac observer acknowledgement.');
        } finally {
            try {
                closeSync(ready);
            } finally {
                closeSync(armed);
            }
        }
    }
    return Reflect.apply(original, this, args);
};
