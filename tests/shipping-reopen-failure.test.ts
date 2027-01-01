import test from 'node:test';
import assert from 'node:assert/strict';
import { shippingReopen } from './fixtures/shipping-reopen.mts';
import { planShippingCycle } from '../scripts/lib/shipping-workload.mjs';

type Launch = Parameters<typeof shippingReopen>[2];
const plan = planShippingCycle('darwin-arm64', 'measured', 23);

for (const cleanupFails of [false, true]) {
    test(
        'A failed reopen preserves the original operation when close ' +
            (cleanupFails ? 'also fails' : 'succeeds'),
        async () => {
            const calls: string[] = [];
            const operation = new Error('private operation detail');
            const cleanup = new Error('private cleanup detail');
            const launch = async () =>
                ({
                    page: {
                        async evaluate() {
                            calls.push('read');
                            throw operation;
                        },
                    },
                    async close() {
                        calls.push('close');
                        if (cleanupFails) throw cleanup;
                    },
                }) as unknown as Awaited<ReturnType<Launch>>;
            await assert.rejects(shippingReopen(plan, 'no-profile-access', launch), (failure) => {
                if (!cleanupFails) assert.equal(failure, operation);
                else {
                    assert.ok(failure instanceof AggregateError);
                    assert.equal(failure.errors.length, 2);
                    assert.equal(failure.errors[0], operation);
                    assert.equal(failure.errors[1], cleanup);
                    assert.equal(failure.cause, operation);
                    assert.doesNotMatch(failure.message, /private|no-profile-access/);
                    assert.match(
                        failure.message,
                        /tests[\\/]shipping-reopen-failure\.test\.ts:\d+:\d+/,
                    );
                }
                return true;
            });
            assert.deepEqual(calls, ['read', 'close']);
        },
    );
}
