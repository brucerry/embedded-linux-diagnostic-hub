import assert from 'node:assert/strict';
import test from 'node:test';
import { zipSync } from 'fflate';
import { archivedMembers, expectedMembers } from '../scripts/ci/shipping-archives.mjs';
import { reviewSubject } from '../scripts/lib/release-review.mjs';
import { acceptProductResult, shippingContract } from '../scripts/lib/shipping-product.mjs';
import {
    requiredCoverage,
    checkProductCensus,
    readProductCensus,
} from '../scripts/lib/shipping-census.mjs';
import {
    controlPlan,
    controlWarmups,
    stockControls,
    verifySensitivity,
} from '../scripts/lib/shipping-sensitivity.mjs';
import { applicableMetrics } from '../scripts/lib/shipping-census.mjs';
import { memoryMetrics } from '../scripts/lib/memory-assessment.mjs';
import { readFile } from 'node:fs/promises';
import { runnerFor, pairNumbers } from '../scripts/lib/shipping-calibration.mjs';
import { PRODUCT_SOAK_TIMING } from '../scripts/lib/product-soak-contract.mjs';
import {
    shippingKinds,
    shippingProfile,
    supportedModes,
    shippingCases,
    shippingScope,
    phaseCount,
} from '../scripts/lib/shipping-workload.mjs';

const hash = (s: string) => reviewSubject(Buffer.from(s)).sha256;
test('A product budget review cannot replace the independent final result signature', () => {
    assert.throws(
        () => acceptProductResult({ shipping: { contract: shippingContract } }, undefined),
        /Independent review is required/,
    );
    assert.throws(() =>
        acceptProductResult({ shipping: { contract: shippingContract }, resultReview: {} }, {}),
    );
});
for (const [type, count] of [
    ['web', 13],
    ['calibration', 7],
    ['enforcement', 19],
] as const) {
    test('Original ' + type + ' ZIP digest, membership and member sizes are mandatory', () => {
        const entries = Object.fromEntries(
            [...expectedMembers(type).keys()].map((n: string) => [n, Buffer.from(n)]),
        );
        const pack = () => Buffer.from(zipSync(entries));
        const record = (b: Buffer) => ({
            bytes: b.length,
            digest: 'sha256:' + reviewSubject(b).sha256,
        });
        const bytes = pack(),
            original = record(bytes);
        assert.equal(archivedMembers(bytes, original, type).size, count);
        bytes[14] ^= 1;
        assert.throws(() => archivedMembers(bytes, original, type), /digest mismatch/);
        entries['extra.json'] = Buffer.from('extra');
        const extra = pack();
        assert.throws(() => archivedMembers(extra, record(extra), type), /Unexpected/);
        delete entries['extra.json'];
        const name = Object.keys(entries)[0];
        entries[name] = Buffer.alloc(0);
        const empty = pack();
        assert.throws(() => archivedMembers(empty, record(empty), type));
        delete entries[name];
        const missing = pack();
        assert.throws(() => archivedMembers(missing, record(missing), type));
    });
}
test('OS worktree census rejects hidden descendants, PID reuse, orphans, foreign roots and cycles', () => {
    const row = (pid: number, parent: number) => ({
        pid,
        parent,
        created: 'tick' + pid,
        rssBytes: 32,
    });
    const os = [row(10, 1), row(20, 10), row(33, 20), row(25, 20), row(36, 33), row(37, 1)];
    const roots = [20];
    const census = readProductCensus(os, roots);
    assert.deepEqual(
        census.map(({ pid }: { pid: number }) => pid),
        [20, 25, 33, 36],
    );
    const binding = {
        images: [{ ...row(10, 1), role: 'controller-target' }, ...census],
        host: { desktop: { holder: 20 } },
    };
    checkProductCensus(census, binding, census);
    assert.throws(() => checkProductCensus(census, binding, census.slice(0, 3)));
    assert.throws(() =>
        checkProductCensus(
            census.map((p: any) => (p.pid === 25 ? { ...p, created: 'later' } : p)),
            binding,
            census,
        ),
    );
    for (const [pid, parent] of [
        [20, 33],
        [33, 37],
        [20, 37],
    ]) {
        assert.throws(() =>
            checkProductCensus(
                census.map((p: any) => (p.pid === pid ? row(pid, parent) : p)),
                binding,
                census,
            ),
        );
    }
    assert.throws(() => readProductCensus([...os, row(20, 10)], roots));
});
test('An unnamed helper, absent native application or different zygote executable invalidates the scope', () => {
    const images = [
        'controller-target',
        'launcher',
        'electron-main',
        'electron-gpu',
        'electron-utility',
        'renderer',
        'linux-zygote',
        'linux-zygote',
        'linux-zygote',
    ].map((role) => ({ role, sha256: 'same', path: 'same', bytes: 1 }));
    const coverage = requiredCoverage('linux-appimage', images);
    assert.deepEqual(coverage['electron-main'].unavailable, ['arrayBuffersBytes']);
    assert.deepEqual(coverage['linux-zygote'].metrics, ['rssBytes']);
    assert.throws(() =>
        requiredCoverage('linux-appimage', [...images, { role: 'electron-helper' }]),
    );
    assert.throws(() =>
        requiredCoverage(
            'linux-appimage',
            images.filter((p) => p.role !== 'launcher'),
        ),
    );
    images[8].sha256 = 'different';
    assert.throws(() => requiredCoverage('linux-appimage', images));
});
function scenario(kind: string, control: string) {
    const plan = controlPlan(kind, control);
    const target = { pid: 123, created: 'bound', role: plan.role };
    const binding = { kind, images: [target] };
    const metrics = applicableMetrics(plan.role, kind);
    const sample = (v: number) => ({
        ...target,
        state: 'running',
        unsupported: ['Only the declared metrics are available in this test'],
        ...Object.fromEntries(
            memoryMetrics.map((k) => [k, !metrics.includes(k) ? null : k === plan.metric ? v : 12]),
        ),
    });
    const identity = hash('unit test only');
    const budget = {
        maxDeltaBytes: 120,
        maxSlopeBytesPerCycle: 21,
        calibrationRuns: Array.from({ length: 10 }, (_, n) => hash('test ' + n)),
    };
    const policy = {
        reviewed: true,
        identitySHA256: identity,
        roles: { [plan.role]: Object.fromEntries(metrics.map((m: string) => [m, budget])) },
    };
    const reference = controlWarmups.map((ordinal) => ({
        phase: 'warmup',
        ordinal,
        stateKey: 'constant/1',
        processes: [sample(10)],
    }));
    const before = { listener: 0, timer: 1, pin: 0 };
    const observed: any = plan.metric
        ? {
              ...target,
              plan,
              points: [1, 2, 3].map((i) => ({
                  retainedMiB: i * plan.chunkMiB!,
                  sample: sample(i * 100 + 10),
              })),
              releasedMiB: 3 * plan.chunkMiB!,
          }
        : { ...target, plan, before, held: { ...before, [control]: 2 }, restored: { ...before } };
    const run = () => verifySensitivity(binding, control, reference, policy, identity, observed);
    return { run, budget, observed, plan };
}
for (const kind of shippingKinds) {
    test('Check targeted control failures and cleanup for ' + kind, () => {
        for (const control of stockControls) {
            const { run, budget, observed, plan } = scenario(kind, control);
            const decision = run();
            assert.equal(decision.control, control);
            assert.equal(decision.role, plan.role);
            if (plan.metric) {
                assert.equal(decision.crossing?.index, 1);
                budget.maxDeltaBytes = 999;
                assert.throws(run, /not detected/);
                budget.maxDeltaBytes = 120;
                budget.maxSlopeBytesPerCycle = 128;
                assert.throws(run, /slope/);
                budget.maxSlopeBytesPerCycle = 21;
                observed.releasedMiB = 0;
                assert.throws(run);
                observed.releasedMiB = plan.chunkMiB! * 3;
                observed.points[1].sample.created = 'reused';
                assert.throws(run);
            } else {
                observed.restored = observed.held;
                assert.throws(run);
                observed.restored = observed.before;
                observed.held = observed.before;
                assert.throws(run);
            }
        }
    });
}

test('Published qualification matrix matches every shipping target, case, control and timing', async () => {
    const matrix = JSON.parse(await readFile('docs/memory-qualification-matrix.json', 'utf8'));
    const products = shippingKinds.map((kind) => {
        const scope = shippingScope(kind);
        const storageCase = scope.startsWith('desktop-')
            ? 'native-stale-catalog-rebuild'
            : 'versionchange';
        const expected = [
            ...matrix.requiredCoverage.map((name: string) =>
                name === 'versionchange' ? storageCase : name,
            ),
            ...matrix.viewerCoverage,
        ].sort();
        assert.equal(expected.length, 45);
        assert.deepEqual(shippingCases(kind), expected);
        return {
            kind,
            scope,
            runner: runnerFor(kind),
            requiredCaseCount: expected.length,
            storageCase,
        };
    });
    assert.equal(products.length * supportedModes.length, 18);
    assert.equal(pairNumbers.length, 10);
    assert.deepEqual(matrix.shipping, {
        workflow: '.github/workflows/qualify-products.yml',
        profile: shippingProfile,
        modes: supportedModes,
        pairsPerMode: pairNumbers.length,
        observers: ['250ms', 'disabled'],
        cycles: phaseCount,
        timing: PRODUCT_SOAK_TIMING,
        controls: stockControls,
        products,
    });
});
