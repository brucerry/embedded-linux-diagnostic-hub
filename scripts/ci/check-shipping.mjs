import { stockControls } from '../lib/shipping-sensitivity.mjs';
// Hosted readback for a single stock VM. Never writes a pass or review.
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { shippingSource } from '../lib/shipping-source.mjs';
import { shippingLane } from '../lib/shipping-workload.mjs';
import { hashFile } from '../lib/staged-artifact-gate.mjs';
import { archiveFor, readShippingPair, replayShipping } from '../lib/shipping-proof.mjs';
const {
    GITHUB_SHA: sourceCommit,
    GITHUB_RUN_ID: runId,
    GITHUB_RUN_ATTEMPT: runAttempt,
    HUB_SCOPE: kind,
    HUB_GC: mode,
    HUB_PURPOSE: purpose,
} = process.env;
const source = await shippingSource(sourceCommit);
const hosted = JSON.parse(await readFile('validation/shipping/hosted.json', 'utf8'));
assert.equal(runAttempt, '1');
const required =
    shippingLane(kind) === 'desktop'
        ? [archiveFor(kind)]
        : [archiveFor('web'), archiveFor('gateway')];
const artifacts = await Promise.all(
    required.map((name) => hashFile(path.join('release', name), name)),
);
let base;
for (const observer of purpose === 'calibration' ? ['250ms', 'disabled'] : ['250ms']) {
    const selected = {
        hosted,
        kind,
        mode,
        purpose,
        observer,
        version: '0.6.0',
        sourceCommit,
        sourceTree: source.tree,
        runId,
        runAttempt,
        artifacts,
    };
    const bytes = await readShippingPair(path.resolve('validation/shipping', observer));
    const result = replayShipping(
        bytes,
        selected,
        source,
        purpose === 'enforcement' ? await readFile(process.env.HUB_SHIPPING_POLICY) : null,
    );
    if (purpose === 'enforcement' || process.env.HUB_REHEARSE_CONTROLS === '1') {
        const seen = new Set([result.cl.job.nonce]);
        for (const control of stockControls) {
            const controlBytes = await readShippingPair(
                path.resolve('validation/shipping/controls', control),
            );
            const negative = replayShipping(
                controlBytes,
                { ...selected, control },
                source,
                purpose === 'enforcement' ? await readFile(process.env.HUB_SHIPPING_POLICY) : null,
            );
            assert.deepEqual(negative.context, result.context);
            assert.deepEqual(negative.binding.hardware, result.binding.hardware);
            assert.ok(!seen.has(negative.cl.job.nonce));
            seen.add(negative.cl.job.nonce);
            console.log(
                JSON.stringify({
                    kind,
                    mode,
                    purpose,
                    detector: negative.control,
                    releaseAcceptance: false,
                }),
            );
        }
    }
    const comparable = structuredClone(result.context);
    delete comparable.config.observer;
    if (base)
        assert.deepEqual(
            comparable,
            base,
            'The matched control did not observe the same runtime, workload and process scope.',
        );
    base = comparable;
    const {
        status,
        totalMs,
        warmupCycles,
        cycles,
        achievedWarmupMs,
        achievedMeasuredMs,
        assessmentIdentity,
        coverage,
    } = result.receipt;
    console.log(
        JSON.stringify({
            kind,
            mode,
            purpose,
            observer,
            status,
            totalMs,
            warmupCycles,
            cycles,
            achievedWarmupMs,
            achievedMeasuredMs,
            assessmentIdentity,
            cases: coverage.length,
            maxDiskBytes: Math.max(...result.cycles.map((c) => c.diskBytes)),
            timeline: result.cl.timeline,
            releaseAcceptance: false,
        }),
    );
}
