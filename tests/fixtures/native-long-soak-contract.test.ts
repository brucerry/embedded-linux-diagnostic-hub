import assert from 'node:assert/strict';
import test from 'node:test';
import {
    NATIVE_LONG_SOAK_TIMING,
    PRODUCT_SOAK_TIMING,
    selectProductSoakTiming,
    validateSoakMeasurementWindow,
    validateStagedGCModes,
} from '../../scripts/lib/product-soak-contract.mjs';
import { soakAssessmentConfig } from './memory-resource-policy';

const profile = {
    id: 'native-long-v1',
    lane: 'desktop',
    platform: 'darwin',
    arch: 'arm64',
    viewer: true,
    component: false,
    sourceCommit: 'a'.repeat(40),
    sourceTree: 'b'.repeat(40),
    adapterSHA256: 'c'.repeat(64),
} as const;
const window = (measuredMs: number, completedCycles = 100) => ({
    schemaVersion: 1,
    clock: 'process-performance-now/v1',
    warmupStartMs: 0,
    warmupEndMs: 300000,
    measuredStartMs: 300000,
    measuredEndMs: 300000 + measuredMs,
    completedCycles,
});
test('legacy timing remains fixed and long native collection does not relax minimum workload', () => {
    assert.equal(selectProductSoakTiming(undefined), PRODUCT_SOAK_TIMING);
    assert.deepEqual(selectProductSoakTiming(profile), NATIVE_LONG_SOAK_TIMING);
    assert.equal(NATIVE_LONG_SOAK_TIMING.minCycles, PRODUCT_SOAK_TIMING.minCycles);
    assert.equal(NATIVE_LONG_SOAK_TIMING.measuredMs, PRODUCT_SOAK_TIMING.measuredMs);
    assert.equal(NATIVE_LONG_SOAK_TIMING.cleanupReserveMs, PRODUCT_SOAK_TIMING.cleanupReserveMs);
    assert.equal(validateSoakMeasurementWindow(window(1800000)).completedCycles, 100);
    assert.throws(() => validateSoakMeasurementWindow(window(18000000)));
    assert.equal(
        validateSoakMeasurementWindow(window(18000000), profile).achievedMeasuredMs,
        18000000,
    );
    for (const value of [
        window(1799999),
        window(19200001),
        window(18000000, 99),
        { ...window(18000000), warmupEndMs: 299999 },
        { ...window(18000000), measuredStartMs: 4000000, measuredEndMs: 22000000 },
    ])
        assert.throws(() => validateSoakMeasurementWindow(value, profile));
});
test('only explicitly scoped native full viewer identity is admitted', () => {
    for (const change of [
        { id: 'standard-v1' },
        { lane: 'gateway' },
        { platform: 'linux' },
        { arch: 'x64' },
        { viewer: false },
        { component: true },
        { sourceCommit: 'unbound' },
        { sourceTree: '' },
        { adapterSHA256: '' },
        { budgetMs: 999999999 },
    ])
        assert.throws(() => selectProductSoakTiming({ ...profile, ...change }));
    const input = {
        lane: 'desktop',
        gcMode: 'normal',
        observer: 'sampled',
        viewer: true,
        component: false,
        requirements: { coverage: [], owners: [] },
    };
    const legacy = soakAssessmentConfig(input);
    assert.equal(Object.hasOwn(legacy, 'timingProfile'), false);
    assert.equal(legacy.ownership.budgetMs, 2400000);
    const extended = soakAssessmentConfig({ ...input, timingProfile: profile });
    assert.deepEqual(extended.timingProfile, profile);
    assert.equal(extended.payloadBytes, 33 * 1024 ** 2);
    assert.equal(extended.ownership.budgetMs, 20700000);
    assert.throws(() =>
        soakAssessmentConfig({ ...input, lane: 'browser', timingProfile: profile }),
    );
    assert.throws(() => soakAssessmentConfig({ ...input, viewer: false, timingProfile: profile }));
});
test('long calibration window cannot promote itself into existing staged qualification', () => {
    const row = (gcMode: string, digest: string) => ({
        status: 'passed',
        gcMode,
        policySHA256: digest.repeat(64),
        assessmentIdentity: digest.repeat(64),
        sourceSHA256: 'a'.repeat(64),
        adapterHash: 'b'.repeat(64),
        achievedWarmupMs: 300000,
        achievedMeasuredMs: 18000000,
        totalMs: 18300000,
        completedCycles: 100,
        receiptSHA256: digest.repeat(64),
    });
    assert.throws(() =>
        validateStagedGCModes({
            schemaVersion: 2,
            timingProfile: profile,
            normalGC: row('normal', 'c'),
            forcedGC: row('forced', 'd'),
        }),
    );
});

import { productJob } from './memory-product-owner';
import {
    createHarnessObserver,
    harnessObserverSHA256,
    validateSupervisorJob,
    validateSupervisorJobBinding,
} from '../../scripts/lib/product-supervisor-contract.mjs';
test('long parent and child identities agree and cannot be promoted to policy enforcement', () => {
    const clock = { now: () => 100, set: () => null, clear: () => {} };
    const legacy = productJob(undefined, clock);
    assert.equal(legacy.schema, 1);
    assert.equal(legacy.budgetMs, 2400000);
    validateSupervisorJob(legacy);
    const job = productJob(undefined, clock, profile);
    assert.equal(job.schema, 2);
    assert.equal(job.budgetMs, 20700000);
    assert.deepEqual(productJob(JSON.stringify(job), clock, profile), job);
    assert.throws(() => productJob(JSON.stringify(job), clock));
    assert.throws(() =>
        productJob(JSON.stringify(job), clock, { ...profile, sourceTree: 'd'.repeat(40) }),
    );
    assert.throws(() => validateSupervisorJob({ ...job, timingProfile: undefined }));
    const binding = {
        jobNonce: job.nonce,
        requestedMode: 'calibration',
        lane: 'desktop',
        viewer: true,
        component: false,
        sourceCommit: profile.sourceCommit,
        sourceTree: profile.sourceTree,
        adapterSHA256: profile.adapterSHA256,
    };
    validateSupervisorJobBinding(job, binding);
    for (const change of [
        { requestedMode: 'full-product' },
        { viewer: false },
        { sourceTree: 'd'.repeat(40) },
        { adapterSHA256: 'e'.repeat(64) },
    ])
        assert.throws(() => validateSupervisorJobBinding(job, { ...binding, ...change }));
});

import { nodeRuntimeIdentity } from './memory-resource-identity';
test('native observer retains actual optional empty Node component versions', async () => {
    const identity = await nodeRuntimeIdentity();
    const observed = createHarnessObserver(identity);
    assert.deepEqual(observed.runtime.versions, identity.versions);
    assert.equal(observed.qualification, false);
    const versions = { ...identity.versions, nghttp3: '', ngtcp2: '' };
    const absentComponents = createHarnessObserver({ ...identity, versions });
    assert.equal(absentComponents.runtime.versions.nghttp3, '');
    assert.equal(absentComponents.runtime.versions.ngtcp2, '');
    const changed = createHarnessObserver({
        ...identity,
        versions: { ...versions, ngtcp2: '1.0.0' },
    });
    assert.notEqual(harnessObserverSHA256(absentComponents), harnessObserverSHA256(changed));
    assert.throws(() =>
        createHarnessObserver({ ...identity, versions: { ...versions, node: '' } }),
    );
    assert.throws(() =>
        createHarnessObserver({ ...identity, versions: { ...versions, nghttp3: 'x'.repeat(257) } }),
    );
});
