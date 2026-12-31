import assert from 'node:assert/strict';
import test from 'node:test';
import { FlowRunner } from '../src/features/automation/runner';
import { fixture, released, settled, until } from './fixtures/runner-cancel-fixture';
import {
    assertRetired,
    observeRetirement,
    retirementState,
} from './fixtures/shipping-runner-retirement';

// Deterministically exercise the missing-WeakRef branch without making tests depend on GC timing.
function collected(observation: ReturnType<typeof observeRetirement>) {
    Object.defineProperty(observation.owner, 'deref', { value: () => undefined });
}

test('stock unmount preserves only observed terminal facts after the exact runner is collected', async () => {
    const f = fixture(FlowRunner, { hold: 'execute' });
    await until(f.entered);
    const observation = observeRetirement(f.runner, 'serial');
    assert.equal(observation.owner.deref(), f.runner);
    f.runner.cancel();
    assert.deepEqual(retirementState(observation), { busy: true, cleanupPending: false });
    assert.throws(() => assertRetired(observation), /before cleanup finishes/);
    f.open();
    await settled(f.running);
    released(f, 1);
    assert.deepEqual(f.reasons, ['cancelled']);
    collected(observation);
    const state = retirementState(observation);
    assert.deepEqual(state, { busy: false, cleanupPending: false });
    state.busy = true;
    assertRetired(observation);
});

test('an unrelated idle runner cannot satisfy a missing or unfinished retirement', async () => {
    const f = fixture(FlowRunner, { hold: 'finish' });
    await until(f.entered);
    const observation = observeRetirement(f.runner, 'serial');
    assert.throws(() => observeRetirement(f.runner, 'viewer'), /still owns work/);
    const other = fixture(FlowRunner);
    await settled(other.running);
    assertRetired(observeRetirement(other.runner, 'viewer'));
    assert.throws(() => observeRetirement(other.runner, 'serial'), /active serial flow/);
    collected(observation);
    assert.throws(() => retirementState(observation), /Missing serial runner/);
    assert.throws(() => assertRetired(observation), /Missing serial runner/);
    f.open();
    await settled(f.running);
});

test('cleanup failure cannot be erased by collection or a later retry', async () => {
    const f = fixture(FlowRunner, { hold: 'execute', finishRejects: 1 });
    await until(f.entered);
    const observation = observeRetirement(f.runner, 'serial');
    f.runner.cancel();
    f.open();
    await settled(f.running);
    assert.equal(f.runner.cleanupPending, true);
    assert.throws(() => assertRetired(observation), /still owns work/);
    await settled(f.runner.retryCleanup());
    assert.equal(f.runner.busy, false);
    collected(observation);
    assert.throws(() => retirementState(observation), /still owns work/);
});

test('missing task, rejected task and reactivated owners prevent a successful remount', async () => {
    const invalid = { busy: true, cleanupPending: false, active: undefined };
    assert.throws(() => observeRetirement(invalid, 'serial'), /active serial flow/);
    const owner = { ...invalid, active: Promise.reject(Error('unexpected rejection')) };
    const rejected = observeRetirement(owner, 'serial');
    await Promise.resolve();
    collected(rejected);
    assert.throws(() => assertRetired(rejected), /task rejected/);
    const f = fixture(FlowRunner, { hold: 'execute' });
    await until(f.entered);
    const observation = observeRetirement(f.runner, 'serial');
    f.runner.cancel();
    f.open();
    await settled(f.running);
    assertRetired(observation);
    const next = f.runner.start(f.plan, {
        ...f.backend,
        acquire: () => () => {},
        execute: async () => {
            throw Error('stop');
        },
        finishFlow: undefined,
    });
    assert.throws(() => assertRetired(observation), /still owns work/);
    f.runner.cancel();
    await settled(next);
});
