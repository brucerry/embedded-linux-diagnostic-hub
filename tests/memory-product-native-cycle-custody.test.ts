import assert from 'node:assert/strict';
import test from 'node:test';
import { keepCycleFailure } from './fixtures/memory-product-native-cycle-custody';

test('a failed cycle releases the owned comparison and preserves its actual failure', async () => {
    let comparisons = 1;
    const error = Error('first serial rejection');
    await assert.rejects(
        keepCycleFailure(
            async () => {
                throw error;
            },
            async () => {
                comparisons--;
            },
        ),
        (seen: unknown) => seen === error,
    );
    assert.equal(comparisons, 0);
});
test('retains both primary and cleanup errors in order', async () => {
    const primary = Error('first serial rejection'),
        secondary = Error('observer disposal refused');
    await assert.rejects(
        keepCycleFailure(
            async () => {
                throw primary;
            },
            async () => {
                throw secondary;
            },
        ),
        (seen: unknown) => {
            assert.ok(seen instanceof AggregateError);
            assert.deepEqual(seen.errors, [primary, secondary]);
            return true;
        },
    );
});
test('does not publish a successful cycle when cleanup failed', async () => {
    await assert.rejects(
        keepCycleFailure(
            async () => ({ qualified: false }),
            async () => {
                throw Error('lost shutdown receipt');
            },
        ),
        /lost shutdown receipt/,
    );
});
