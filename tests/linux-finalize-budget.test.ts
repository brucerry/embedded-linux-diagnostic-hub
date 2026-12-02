import assert from 'node:assert/strict';
import test from 'node:test';
import {
    linuxSetupExecutionLimit,
    LINUX_SETUP_STANDARD_WINDOW_MS,
} from '../electron/linux-native-backend.ts';
import type { LinuxModelPlan } from '../electron/linux-transaction-model.ts';

test('only finalize plans with a predecessor or cleanup ledger have a larger execution budget', () => {
    const actions = ['install', 'repair', 'update', 'rollback', 'resume', 'launch', 'finalize'];
    const reviews = [
        { previous: null, history: null },
        { previous: null, history: { completed: {} } },
        { previous: {}, history: null },
        { previous: null, history: { cleanup: {} } },
    ];
    for (const action of actions) {
        for (const [index, review] of reviews.entries()) {
            const expected = action === 'finalize' && index >= 2 ? 900_000 : 120_000;
            assert.equal(linuxSetupExecutionLimit({ action, review } as LinuxModelPlan), expected);
        }
    }
    assert.equal(LINUX_SETUP_STANDARD_WINDOW_MS, 120_000);
});
