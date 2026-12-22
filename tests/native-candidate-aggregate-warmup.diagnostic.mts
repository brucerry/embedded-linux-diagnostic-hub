import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { createNativeAggregateDriver } from './fixtures/memory-product-aggregate-native';
import { aggregateSupported } from './fixtures/memory-product-aggregate-contract';

assert.equal(process.platform, 'darwin');
assert.equal(process.arch, 'arm64');
assert.equal(process.env.HUB_PRIVATE_CANDIDATE_NATIVE_RUN, '1');
assert.equal(process.env.HUB_NATIVE_MEASURED_PROFILE, 'native-long-v1');
const runner = await fs.realpath(process.env.RUNNER_TEMP ?? '');
const root = await fs.realpath(process.env.HUB_PRIVATE_CANDIDATE_WARMUP ?? '');
assert.equal(path.dirname(root), runner);
assert.match(path.basename(root), /^\.hub-candidate-warmup-[a-zA-Z0-9]+$/);
const sourceProfile = 'candidate-native-1324da88' as const;
const marks = new Set<string>();
const union = new Set<string>();
const required = aggregateSupported(true, 'desktop');
assert.equal(required.length, 45);
const driver = await createNativeAggregateDriver({
    lane: 'desktop',
    sourceProfile,
    gcMode: 'normal',
    profile: path.join(root, 'profile'),
    viewer: true,
    measuredNative: true,
    workDeadlineMs: Number(process.hrtime.bigint() / 1000000n) + 2400000,
    emit: async (stage, data) => {
        marks.add(stage);
        console.log('Candidate aggregate stage: ' + stage);
        if (stage === 'aggregate-native-cycle-failed') console.log(JSON.stringify(data));
    },
});
const rows: { ordinal: number; elapsedMs: number; coverage: string[]; capturedBytes: number; exportedBytes: number }[] = [];
let failure: unknown;
try {
    assert.deepEqual(driver.capabilities.unsupported, {});
    assert.deepEqual([...driver.capabilities.supported].sort(), [...required].sort());
    // This exercises the actual measured-driver paths. Eight cycles are not a
    // resource qualification: no 100-cycle window or reviewed policy is issued.
    for (let ordinal = 11; ordinal < 19; ordinal++) {
        const started = performance.now();
        const cycle = await driver.cycle({
            phase: 'measured',
            ordinal,
            payloadBytes: 33 * 1024 ** 2,
            catalogMode: ordinal % 2 ? 'growing' : 'constant',
        });
        assert.ok(cycle.capturedBytes >= 33 * 1024 ** 2);
        assert.ok(cycle.exportedBytes >= 33 * 1024 ** 2);
        for (const name of cycle.coverage) union.add(name);
        for (const name of ['export-cancel', 'export-failure', 'sqlite-catalog-retirement-rebuild'])
            assert.ok(cycle.coverage.includes(name), 'Missing actual joined case: ' + name);
        const owners = await driver.snapshotOwners('diagnostic-cycle-' + ordinal);
        assert.ok(Object.keys(owners).length > 0);
        assert.ok(Object.values(owners).every((value) => value === 0));
        assert.deepEqual(await fs.readdir(path.join(root, 'native-downloads')), []);
        const row = {
            ordinal,
            elapsedMs: performance.now() - started,
            coverage: cycle.coverage,
            capturedBytes: cycle.capturedBytes,
            exportedBytes: cycle.exportedBytes,
        };
        rows.push(row);
        console.log('HUB_NATIVE_ORDINAL_DIAGNOSTIC ' + JSON.stringify(row));
    }
    assert.deepEqual([...union].sort(), [...required].sort());
    assert.equal(rows.length, 8);
    assert.ok(marks.has('aggregate-native-cohort-retired'));
    assert.ok(marks.has('actual-native-empty-export-refusal'));
} catch (error) {
    failure = error;
}
try {
    await driver.teardown();
    await driver.assertDescendantsExited();
} catch (error) {
    if (failure) throw new AggregateError([failure, error], 'Native diagnostic and teardown failed.');
    throw error;
}
if (failure) throw failure;
console.log('HUB_NATIVE_ORDINAL_DIAGNOSTIC_SUMMARY ' + JSON.stringify({
    sourceProfile,
    qualified: false,
    scope: 'eight-cycle native workload diagnostic only',
    completedCycles: rows.length,
    coverage: [...union].sort(),
    elapsedMs: rows.reduce((total, row) => total + row.elapsedMs, 0),
}));
console.log('HUB_NATIVE_EIGHT_CYCLE_DIAGNOSTIC_PASSED');
