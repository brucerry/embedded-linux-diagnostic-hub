// Integrate evidence from the current tag attempt only. The Actions API is used in
// observer steps, never in the product process. All archive lookups have fixed names.
import assert from 'node:assert/strict';
import path from 'node:path';
import { appendFile, readFile } from 'node:fs/promises';
import { shippingSource } from '../lib/shipping-source.mjs';
import { shippingKinds, shippingScope } from '../lib/shipping-workload.mjs';
import { readBoundedReceiptBytes } from '../lib/bounded-receipt-json.mjs';
import { installerReader, writeEvidence } from '../lib/installer-proof.mjs';
import { canonicalRecord, reviewSubject } from '../lib/release-review.mjs';
import { canonicalInput, modeNames } from '../lib/shipping-proof.mjs';
import {
    pairNumbers,
    calibrationName,
    enforcementName,
    reviewName,
    repository,
    runnerFor,
    buildCalibration,
    authorizedPolicy,
    unitSelection,
    expectedHost,
} from '../lib/shipping-calibration.mjs';
import {
    productKinds,
    productScopes,
    productLane,
    productSelection,
    receiptDirectory,
    buildProductProof,
    acceptProductResult,
} from '../lib/shipping-product.mjs';
import { producerFiles, hashFile, verifyProducerEvidence } from '../lib/staged-artifact-gate.mjs';
import { heldArchive } from './shipping-archives.mjs';
import { liveJobs } from './shipping-service.mjs';

const {
    GITHUB_SHA: sourceCommit,
    GITHUB_RUN_ID: runId,
    GITHUB_RUN_ATTEMPT: runAttempt,
    GITHUB_REF,
    GITHUB_REPOSITORY,
    GITHUB_ACTIONS,
    HUB_SCOPE: kind,
    HUB_GC: mode,
} = process.env;
assert.equal(GITHUB_ACTIONS, 'true');
assert.equal(GITHUB_REPOSITORY, repository);
assert.equal(GITHUB_REF, 'refs/tags/v0.6.0');
assert.equal(runAttempt, '1');
assert.match(runId, /^[1-9]\d+$/);
const [command, lane] = process.argv.slice(2);
const version = JSON.parse(await readFile('package.json', 'utf8')).version;
assert.equal(version, '0.6.0');
const source = await shippingSource(sourceCommit);
const context = { version, sourceCommit, sourceTree: source.tree, runId, runAttempt };
const readout = 'validation/reviewed';
const sealed = 'validation/product-seal';
const write = (dir, file, bytes) => writeEvidence(dir, [[file, bytes]]);
const label = (kind, mode) => 'reviewed-' + reviewName(kind, mode);
const names = async (scope) =>
    Promise.all(
        producerFiles(version, scope).map((name) => hashFile(path.join('release', name), name)),
    );
async function select(scope) {
    const desktop = scope.startsWith('desktop-');
    const draft = scope.startsWith('desktop-darwin-')
        ? canonicalInput(await readBoundedReceiptBytes('validation/draft-assets.json', 16384))
        : [];
    const companions = desktop ? [] : await names(scope === 'web' ? 'gateway' : 'web');
    return { ...context, scope, draft, artifacts: await names(scope), companions };
}
function rawReader(raw, service, selection) {
    const { kind, mode } = selection;
    const reviewed = label(kind, mode);
    let active, archive;
    return async (file, limit) => {
        if (['approval.json', 'review-input.json', 'policy.json'].includes(file))
            return raw(reviewed + '/' + file, limit);
        const parts = file.split('/');
        const enforcement = parts[0] === 'enforcement';
        assert.ok(enforcement || parts[0] === 'calibration');
        const pair = enforcement ? null : Number(parts[1]);
        assert.ok(enforcement || pairNumbers.includes(pair));
        const base = enforcement ? enforcementName(kind, mode) : calibrationName(kind, mode, pair);
        const key = parts.slice(enforcement ? 1 : 2).join('/');
        if (key === 'job.json') {
            const job = service.read(kind, mode, pair);
            assert.equal(job.artifact.name, base);
            archive = await heldArchive(raw, job.artifact, parts[0]);
            active = base;
            const collection = canonicalInput(await archive('hosted.json', 16384));
            assert.deepEqual(collection, expectedHost(job, selection, pair));
            return canonicalRecord(job);
        }
        assert.equal(base, active);
        return archive((enforcement && !key.startsWith('controls/') ? '250ms/' : '') + key, limit);
    };
}
if (command === 'plan') {
    const family = process.env.HUB_PRODUCT_FAMILY;
    assert.ok(['mac', 'standard'].includes(family));
    const selected = shippingKinds.filter(
        (kind) => kind.startsWith('darwin-') === (family === 'mac'),
    );
    const trials = modeNames.flatMap((mode) =>
        selected.map((kind) => ({ kind, mode, runner: runnerFor(kind) })),
    );
    const calibrate = pairNumbers.flatMap((pair) => trials.map((item) => ({ ...item, pair })));
    assert.equal(calibrate.length, family === 'mac' ? 40 : 140);
    const products = productScopes
        .filter((scope) => selected.some((k) => shippingScope(k) === scope))
        .map((scope) => ({
            scope,
            lane: productLane(scope),
            pattern: '@(' + productKinds(scope).join('|') + ')',
        }));
    for (const [key, include] of Object.entries({ trials, calibrate, products })) {
        await appendFile(process.env.GITHUB_OUTPUT, key + '=' + JSON.stringify({ include }) + '\n');
    }
} else if (command === 'seal') {
    const scope = productScopes.find((x) => productLane(x) === lane);
    assert.ok(scope);
    const service = liveJobs(context);
    const selected = { ...(await select(scope)), service };
    const raw = await installerReader('validation/collected');
    const mapped = new Map();
    for (const k of productKinds(scope))
        for (const m of modeNames)
            mapped.set(
                receiptDirectory(k, m),
                rawReader(raw, service, unitSelection(productSelection(selected, k, m))),
            );
    let webArchive, webJob;
    if (scope === 'web') {
        const identity = canonicalInput(
            await raw('shipping-web-build/web-startup-selection.json', 16384),
        );
        webJob = service.web(identity.observer.jobId);
        webArchive = await heldArchive(raw, webJob.artifact, 'web');
    }
    const take = async (file, limit) => {
        if (scope === 'web' && file.startsWith('web/')) {
            if (file === 'web/hosted-job.json') return canonicalRecord(webJob);
            return webArchive(file.slice(4), limit);
        }
        for (const [prefix, reader] of mapped)
            if (file.startsWith(prefix)) return reader(file.slice(prefix.length), limit);
        throw Error('Unrecognized product evidence path.');
    };
    const retain = (file, bytes) => write(sealed, file, bytes);
    const proof = await buildProductProof(
        selected,
        source,
        async (file, limit) => {
            const bytes = await take(file, limit);
            assert.ok(bytes.length > 0 && bytes.length <= limit);
            await retain(file, bytes);
            return bytes;
        },
        retain,
    );
    await write('validation/product-review', lane + '.json', canonicalRecord(proof));
    console.log(
        JSON.stringify({
            scope,
            units: proof.shipping.units.length,
            receipt: reviewSubject(canonicalRecord(proof)),
        }),
    );
} else if (command === 'finalize') {
    const scope = productScopes.find((x) => productLane(x) === lane);
    assert.ok(scope);
    const proof = canonicalInput(
        await readBoundedReceiptBytes('validation/product-review/' + lane + '.json', 1024 ** 2),
    );
    const review = canonicalInput(await readBoundedReceiptBytes('validation/result.json', 16384));
    const receipt = acceptProductResult(proof, review);
    await verifyProducerEvidence(sealed, receipt, {
        ...(await select(scope)),
        service: liveJobs(context),
    });
    await write(sealed, lane + '.json', canonicalRecord(receipt));
    console.log(
        JSON.stringify({ scope, result: reviewSubject(canonicalRecord(receipt)), reviewed: true }),
    );
} else {
    assert.ok(shippingKinds.includes(kind) && modeNames.includes(mode));
    const scope = shippingScope(kind);
    const currentSelection = unitSelection(productSelection(await select(scope), kind, mode));
    if (command === 'prepare') {
        const raw = await installerReader('validation/collected');
        const report = await buildCalibration(
            currentSelection,
            source,
            rawReader(raw, liveJobs(context), currentSelection),
        );
        const evidence = canonicalRecord(report);
        assert.ok(evidence.length <= 4 * 1024 ** 2);
        await write(readout, 'review-input.json', evidence);
        console.log(
            JSON.stringify({ kind, mode, report: reviewSubject(evidence), reviewed: false }),
        );
    } else {
        assert.ok(['authorize', 'precheck'].includes(command));
        const reviewed = await installerReader(readout);
        const report = canonicalInput(await reviewed('review-input.json', 4 * 1024 ** 2));
        assert.deepEqual(report.selection, currentSelection);
        assert.deepEqual(report.source, source);
        const policy = authorizedPolicy(report, await reviewed('approval.json', 65536));
        if (command === 'authorize') {
            await write(readout, 'policy.json', policy);
        } else {
            assert.equal(process.env.HUB_PURPOSE, 'enforcement');
            assert.ok((await reviewed('policy.json', 256 * 1024)).equals(policy));
            await appendFile(
                process.env.GITHUB_ENV,
                'HUB_SHIPPING_POLICY=' +
                    readout +
                    '/policy.json\nHUB_SHIPPING_POLICY_SHA256=' +
                    reviewSubject(policy).sha256 +
                    '\n',
            );
        }
        console.log(JSON.stringify({ kind, mode, verifiedPolicy: reviewSubject(policy) }));
    }
}
