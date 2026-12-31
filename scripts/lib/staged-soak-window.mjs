import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { PRODUCT_SOAK_TIMING, validateSoakMeasurementWindow } from './product-soak-contract.mjs';

/** Each sample follows real workload closure. Time spent waiting between cycles is recorded. */
export async function observeStagedSoak(cycle, emit) {
    const timing = PRODUCT_SOAK_TIMING;
    const cadence = 16500;
    const warmupStartMs = performance.now();

    async function phase(name, start, minimumMs, minimumCycles) {
        let completed = 0;
        do {
            const elapsed = performance.now() - start;
            assert.ok(
                elapsed <
                    (name === 'warmup' ? timing.warmupMs + cadence : timing.measuredDeadlineMs),
                'Staged workload exceeded its observation window.',
            );
            const openedAt = performance.now();
            const data = await cycle(name, completed + 1);
            completed++;
            await emit({
                phase: name,
                ordinal: completed,
                openedAt,
                closedAt: performance.now(),
                ...data,
            });
            if (name === 'measured' && completed % 20 === 0)
                process.stdout.write('Completed ' + completed + ' staged measured cycles.\n');
            const after = performance.now();
            if (after - start < minimumMs || completed < minimumCycles) {
                const next = Math.min(start + completed * cadence, start + minimumMs);
                if (next > after) await wait(Math.ceil(next - after));
            }
        } while (performance.now() - start < minimumMs || completed < minimumCycles);
        return completed;
    }

    const warmupCycles = await phase('warmup', warmupStartMs, timing.warmupMs, 1);
    const warmupEndMs = performance.now();
    const measuredStartMs = warmupEndMs;
    const completedCycles = await phase(
        'measured',
        measuredStartMs,
        timing.measuredMs,
        timing.minCycles,
    );
    const window = {
        schemaVersion: 1,
        clock: 'process-performance-now/v1',
        warmupStartMs,
        warmupEndMs,
        measuredStartMs,
        measuredEndMs: performance.now(),
        completedCycles,
    };
    validateSoakMeasurementWindow(window);
    return { window, warmupCycles };
}
