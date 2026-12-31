// Negative controls always run in fresh processes, after the clean run. Only a
// detector-specific crossing plus observed recovery and normal retirement counts.
import assert from 'node:assert/strict';
import {
    MemoryAssessment,
    median,
    validateMemoryPolicy,
    validateProcessSample,
} from './memory-assessment.mjs';
import { shippingLane } from './shipping-workload.mjs';
import { count } from './shipping-operations.mjs';
export const stockControls = ['js', 'buffer', 'listener', 'timer', 'pin'];
export const controlWarmups = [0, 6, 10];
const state = 'constant/1';
export const listenerKey = 'window/hub-retention-control/false';
export function ownerCounts(owners, native) {
    return {
        listener: owners.resources.listeners[listenerKey] ?? 0,
        timer: owners.resources.mounted.interval,
        pin: native ? native.capture.owners.pin : owners.owners.pin,
    };
}
export function boundedControls(facts) {
    for (const name of ['listener', 'timer', 'pin']) {
        const value = facts[name],
            baseline = name === 'timer' ? 1 : 0;
        count(value);
        if (value !== baseline)
            throw Error('unsettled product ' + name + ' count ' + value + ' expected ' + baseline);
    }
}
export function controlPlan(kind, control) {
    assert.ok(stockControls.includes(control));
    const lane = shippingLane(kind);
    const role = lane === 'desktop' ? 'electron-main' : lane === 'gateway' ? 'gateway' : 'renderer';
    const metric =
        role === 'renderer' && (control === 'buffer' || kind === 'firefox' || kind === 'webkit')
            ? 'rssBytes'
            : control === 'js'
              ? 'heapUsedBytes'
              : role === 'electron-main'
                ? 'externalBytes'
                : 'arrayBuffersBytes';
    return ['js', 'buffer'].includes(control)
        ? { control, role, metric, steps: 3, chunkMiB: metric === 'rssBytes' ? 128 : 64 }
        : { control, role: control === 'pin' && lane === 'desktop' ? 'electron-main' : 'renderer' };
}
export function verifySensitivity(
    binding,
    control,
    reference,
    policy,
    assessmentIdentity,
    observed,
) {
    const { kind, images } = binding,
        plan = controlPlan(kind, control);
    assert.deepEqual(observed.plan, plan);
    const targets = images.filter((i) => i.role === plan.role);
    assert.equal(targets.length, 1);
    const [target] = targets;
    assert.equal(observed.pid, target.pid);
    assert.equal(observed.created, target.created);
    assert.equal(reference.length, 3);
    assert.ok(
        reference.every(
            (r, i) =>
                r.phase === 'warmup' && r.ordinal === controlWarmups[i] && r.stateKey === state,
        ),
    );
    const sampled = (rows) => {
        const instances = rows.filter(
            (p) => p.pid === target.pid && p.created === target.created && p.role === plan.role,
        );
        assert.equal(instances.length, 1);
        validateProcessSample(instances[0]);
        assert.equal(instances[0].state, 'running');
        return instances[0];
    };
    const warm = reference.map((row) => sampled(row.processes));
    if (policy)
        validateMemoryPolicy(
            policy,
            assessmentIdentity,
            [...new Set(images.map((i) => i.role))].sort(),
        );
    if (!plan.metric) {
        boundedControls(observed.before);
        const held = observed.held;
        assert.deepEqual(held, { ...observed.before, [control]: held[control] });
        assert.ok(held[control] > observed.before[control]);
        const reason =
            'unsettled product ' +
            control +
            ' count ' +
            held[control] +
            ' expected ' +
            observed.before[control];
        assert.throws(() => boundedControls(held), { message: reason });
        assert.deepEqual(observed.restored, observed.before);
        boundedControls(observed.restored);
        return { control, role: plan.role, reason };
    }
    const { metric, role, steps, chunkMiB } = plan;
    assert.equal(observed.points.length, steps);
    const baseline = median(warm.map((p) => p[metric]));
    const budget = policy?.roles[role][metric];
    const probe = policy ? new MemoryAssessment(policy) : null;
    for (const p of warm) probe?.warm([p], state);
    let crossing = null;
    const series = [];
    for (const [index, point] of observed.points.entries()) {
        const { sample, retainedMiB } = point;
        assert.equal(retainedMiB, chunkMiB * (index + 1));
        const p = sampled([sample]);
        count(p[metric], 1);
        const delta = p[metric] - baseline;
        series.push(p[metric]);
        if (probe && !crossing) {
            // Use the actual assessor, retaining the specific detector and the
            // first inadmissible *observed* sample. An unrelated error cannot pass.
            try {
                probe.observe([p], state);
            } catch (error) {
                assert.ok(
                    delta > budget.maxDeltaBytes,
                    'Wrong negative-control metric was tripped.',
                );
                const reason =
                    'retained-memory-growth ' +
                    JSON.stringify([state, p.pid, p.created, role, metric]) +
                    ': ' +
                    delta +
                    ' exceeds reviewed delta ' +
                    budget.maxDeltaBytes +
                    '.';
                assert.equal(error.message, reason);
                crossing = { index, delta, reason };
            }
        }
    }
    const slope = (series[2] - series[0]) / 2;
    if (policy) {
        assert.ok(crossing, 'Deliberate retention was not detected by the approved policy.');
        assert.ok(
            slope > budget.maxSlopeBytesPerCycle,
            'Control slope is not separated from the approved budget.',
        );
    }
    assert.equal(observed.releasedMiB, chunkMiB * steps);
    return { control, role, metric, baseline, series, crossing, slope };
}
