import assert from 'node:assert/strict';
import type { ExportDiagnosticOutcome } from './native-aggregate-export-workload';
import type { verifyNativeAggregateExport } from './native-aggregate-export-observation';

type Receipt = ReturnType<typeof verifyNativeAggregateExport>;

/** One adapter per renderer session. Diagnostic only; never emits measured coverage. */
export function createNativeMemoryExportPair(run: (outcome: ExportDiagnosticOutcome) => Promise<Receipt>) {
    const seen = new Set<number>();
    let busy = false;
    let poisoned = false;
    return async () => {
        assert.ok(!busy && !poisoned, 'The native export diagnostic session is unavailable.');
        busy = true;
        try {
            const verified: Receipt[] = [];
            for (const outcome of ['cancelled', 'read-failure'] as const) {
                const receipt = await run(outcome); // Native UI and retirement checks settle first.
                assert.equal(receipt.scope, 'native aggregate export observation');
                assert.equal(receipt.outcome, outcome);
                assert.equal(receipt.qualified, false);
                assert.ok(Number.isSafeInteger(receipt.requestID) && receipt.requestID > 0);
                assert.ok(!seen.has(receipt.requestID), 'A native operation ID was reused.');
                seen.add(receipt.requestID);
                verified.push(Object.freeze({ ...receipt }));
            }
            return Object.freeze({ observations: Object.freeze(verified), qualified: false as const });
        } catch (error) {
            poisoned = true;
            throw error;
        } finally {
            busy = false;
        }
    };
}
