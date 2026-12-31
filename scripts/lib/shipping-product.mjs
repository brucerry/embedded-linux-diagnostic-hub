// A released product is selected by scope, never by a list supplied by the producer.
// Both Linux formats and all three browser engines have their own complete GC pairs.
import assert from 'node:assert/strict';
import { shippingKinds, shippingScope, shippingProfile } from './shipping-workload.mjs';
import { checkLoader, digest } from './shipping-assessment.mjs';
import { canonicalInput, archiveFor, modeNames } from './shipping-proof.mjs';
import { consumeUnit, pairNumbers, macInventory } from './shipping-calibration.mjs';
import { canonicalRecord, reviewSubject, verifyReleaseReview } from './release-review.mjs';
import { shippingWebProof } from './shipping-web-proof.mjs';
import { consumeStagedGCEvidence } from './product-soak-contract.mjs';

export const shippingContract = 'same-run-shipping-evidence/v1';
export const productKinds = (scope) =>
    shippingKinds.filter((kind) => shippingScope(kind) === scope);
export const productScopes = [...new Set(shippingKinds.map(shippingScope))];
export const productLane = (scope) => scope.replace(/^desktop-/, '');
export const receiptDirectory = (kind, mode) => 'product/' + kind + '/' + mode + '/';
const record = (path, bytes) => ({ path, ...reviewSubject(bytes) });
export function productSelection(input, kind, mode) {
    assert.equal(shippingScope(kind), input.scope);
    assert.ok(modeNames.includes(mode));
    const artifacts = input.scope.startsWith('desktop-')
        ? input.artifacts
        : [...input.artifacts, ...input.companions];
    return { ...input, artifacts, kind, mode };
}
export function authenticatedRawReader(read, kind, mode, service) {
    return async (name, max) => {
        const bytes = await read(name, max);
        if (service && name.endsWith('/job.json')) {
            const index = Number(name.split('/')[1]);
            const pair = name === 'enforcement/job.json' ? null : index;
            assert.ok(pair === null || pairNumbers.includes(pair));
            assert.deepEqual(
                canonicalInput(bytes),
                service.read(kind, mode, pair),
                'Service identity no longer matches the exact job and artifact.',
            );
        }
        return bytes;
    };
}
function productCase(id, evidence) {
    assert.ok(evidence.length > 0);
    const command =
        id.startsWith('web-') && !id.endsWith('resource-qualification')
            ? [
                  'node',
                  'scripts/ci/ship-web.mjs',
                  'build',
                  '&&',
                  'bash',
                  'scripts/ci/ship-web-startup.sh',
              ]
            : ['bash', 'scripts/ci/shipping-lab.sh', '&&', 'node', 'scripts/ci/check-shipping.mjs'];
    return { id, command, status: 'passed', exitCode: 0, signal: null, evidence };
}
function runtime(binding) {
    const { system, harness } = binding;
    return {
        platform: system.platform,
        arch: system.arch,
        osRelease: system.release,
        node: harness.versions.node,
        executable: harness.executablePath,
        executableSHA256: harness.executableSHA256,
    };
}
function matchImages(kind, observed, expected) {
    if (!expected.applications) return;
    const matches = expected.applications.filter((row) => row.asset === archiveFor(kind));
    assert.equal(matches.length, 1, 'The selected packaged runtime lacks a consumer identity.');
    const [app] = matches;
    assert.equal(observed.executable.sha256, app.executableSHA256);
    assert.equal(observed.asar.sha256, app.asarSHA256);
}
export async function buildProductProof(expected, source, read, writeDerived) {
    const { version, sourceCommit, sourceTree, runId, runAttempt, scope, artifacts, service } =
        expected;
    const { producerFiles, producerCases, validateProducerReceipt } =
        await import('./staged-artifact-gate.mjs');
    assert.ok(productScopes.includes(scope));
    assert.equal(source.commit, sourceCommit);
    assert.equal(source.tree, sourceTree);
    assert.equal(runAttempt, '1');
    assert.equal(version, '0.6.0');
    const names = producerFiles(version, scope);
    assert.deepEqual(
        artifacts.map((v) => v.name),
        names,
    );
    const isDesktop = scope.startsWith('desktop-');
    if (!isDesktop)
        assert.deepEqual(
            expected.companions.map((v) => v.name),
            producerFiles(version, scope === 'web' ? 'gateway' : 'web'),
        );
    const web = scope === 'web' ? await shippingWebProof(expected, read, service) : null;
    const loader = {},
        profiles = {},
        kinds = productKinds(scope),
        units = [],
        all = [],
        inventory = [];
    let primary;
    const used = new Set();
    for (const kind of kinds) {
        const modes = {};
        for (const mode of modeNames) {
            const prefix = receiptDirectory(kind, mode);
            const keep = async (name, max) => {
                const bytes = await read(prefix + name, max);
                const ref = record(prefix + name, bytes);
                assert.ok(!used.has(ref.path));
                used.add(ref.path);
                all.push(ref);
                return bytes;
            };
            const unit = await consumeUnit(
                productSelection(expected, kind, mode),
                source,
                authenticatedRawReader(keep, kind, mode, service),
            );
            primary ??= unit.binding;
            const { binding, context, gc, job, report, approval } = unit;
            const host = binding.host,
                loaded = host.desktop?.loaded;
            const provenance = (host.desktop ?? host.gateway).loader;
            checkLoader(provenance);
            loader[kind] ??= provenance;
            assert.deepEqual(loader[kind], provenance);
            assert.equal(digest(provenance), context.surface.loaderSHA256);
            if (loaded) matchImages(kind, loaded, expected);
            if (web) assert.equal(host.browser.version, web.browserVersions[kind]);
            if (mode === 'normal')
                inventory.push({
                    kind,
                    asset: host.archive,
                    ...(loaded ? { loaded } : { gateway: host.gateway.archive }),
                });
            else {
                const first = profiles[kind + '/normal'];
                assert.deepEqual(first.surface, context.surface);
                assert.deepEqual(first.scope.roles, context.scope.roles);
                assert.deepEqual(first.system, context.system);
                assert.equal(first.harness.executableSHA256, context.harness.executableSHA256);
            }
            profiles[kind + '/' + mode] = context;
            modes[mode] = {
                gc,
                hardware: binding.hardware,
                controls: unit.controls,
                jobId: job.id,
                report,
                approval,
            };
        }
        units.push({ kind, normal: modes.normal, forced: modes.forced });
    }
    const fields = { version, sourceCommit, sourceTree, runId, runAttempt, scope };
    const retained = async (name, value) => {
        const file = 'product/' + productLane(scope) + '/' + name + '.json';
        const raw = canonicalRecord(value);
        assert.ok(raw.length <= 4 * 1024 ** 2);
        if (writeDerived) await writeDerived(file, raw);
        else
            assert.ok(
                (await read(file, 4 * 1024 ** 2)).equals(raw),
                'Derived ' + name + ' disagrees with observation.',
            );
        return record(file, raw);
    };
    const contract = { ...fields, contract: shippingContract, profile: shippingProfile };
    const profile = await retained('runtime', { ...contract, source, artifacts, profiles });
    const loaders = await retained('loaders', { ...contract, loader });
    const cases = web ? web.cases.map((row) => productCase(row.id, row.evidence)) : [];
    const runtimeRefs = [profile, loaders];
    if (scope === 'gateway') {
        const staging = await retained('archives', {
            ...contract,
            inventory,
            companions: expected.companions,
            artifacts,
        });
        cases.push(productCase('gateway-archive-source-integrity', [staging]));
    }
    if (web) all.push(...runtimeRefs);
    else
        cases.push(
            productCase(
                isDesktop
                    ? 'desktop-production-runtime-profile'
                    : 'gateway-production-runtime-profile',
                runtimeRefs,
            ),
        );
    cases.push(productCase(producerCases(scope).at(-1), all));
    const shipping = {
        contract: shippingContract,
        profile: shippingProfile,
        units,
        inventory,
        draft: macInventory(kinds[0], expected.draft),
        ...(web ? { job: web.job } : {}),
    };
    const receipt = {
        schemaVersion: 2,
        kind: 'staged-artifact-producer',
        status: 'passed',
        ...fields,
        qualificationScope: 'full-product',
        artifacts,
        runtime: runtime(primary),
        runtimeProfileSHA256: profile.sha256,
        ...(isDesktop ? { electronVersion: primary.host.desktop.runtime.electron } : {}),
        ...(web
            ? { browserVersions: web.browserVersions }
            : { optionalNativeAddon: 'absent', loaderProvenanceSHA256: loaders.sha256 }),
        normalGC: units[0].normal.gc,
        forcedGC: units[0].forced.gc,
        shipping,
        cases,
    };
    validateProducerReceipt(receipt, expected);
    assert.ok(canonicalRecord(receipt).length < 1024 ** 2);
    return receipt;
}
// A budget signature authorizes one policy for observation. This second
// subject includes the actual positive and deliberate failures, complete
// evidence references, exact artifacts, hosted attempt and both GC modes.
export function acceptProductResult(proof, resultReview) {
    assert.equal(proof.shipping.contract, shippingContract);
    assert.ok(!Object.hasOwn(proof, 'resultReview'));
    verifyReleaseReview('memory', resultReview, canonicalRecord(proof));
    const receipt = { ...proof, resultReview };
    assert.ok(canonicalRecord(receipt).length < 1024 ** 2);
    return receipt;
}
export async function replayProductProof(receipt, expected, read) {
    const { shippingSource } = await import('./shipping-source.mjs');
    const proof = await buildProductProof(
        expected,
        await shippingSource(expected.sourceCommit),
        read,
    );
    const accepted = acceptProductResult(proof, receipt.resultReview);
    assert.deepEqual(
        receipt,
        accepted,
        'Full-product receipt differs from the signed observations and verified staged runtimes.',
    );
    // The public gate also invokes the original GC contract for the primary pair.
    for (const unit of proof.shipping.units.slice(1)) {
        await consumeStagedGCEvidence(
            { ...proof, normalGC: unit.normal.gc, forcedGC: unit.forced.gc },
            expected,
            read,
        );
    }
    return accepted;
}
