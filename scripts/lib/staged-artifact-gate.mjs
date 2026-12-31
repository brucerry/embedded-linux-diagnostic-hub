import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import {
    includesWindowsSetup,
    releaseAssets,
    releaseMetadata,
    LINUX_ASSET,
    LINUX_ARCHIVE,
} from './release-assets.mjs';
import { WINDOWS_SETUP_ASSET, windowsSetupInfoName } from './windows-setup-release.mjs';
import { readBoundedJSON, readBoundedReceiptBytes } from './bounded-receipt-json.mjs';
import { replayReviewedInstaller, safeEvidencePath } from './installer-proof.mjs';
import { replayProductProof, shippingContract } from './shipping-product.mjs';
import { consumeFinalWebStartupEvidence } from './final-web-startup-evidence.mjs';
import { validateStagedGCModes, consumeStagedGCEvidence } from './product-soak-contract.mjs';
import {
    requiresStagedMacRuntimeBinding,
    validateStagedMacRuntimeBinding,
} from './staged-mac-runtime.mjs';
import {
    validateInstallerRun,
    validateInstallerReferences,
    consumeInstallerLifecycleEvidence,
} from './installer-lifecycle-evidence.mjs';
export { readBoundedJSON } from './bounded-receipt-json.mjs';

export const PLATFORM_LANES = Object.freeze([
    { id: 'win32-x64', platform: 'win32', arch: 'x64' },
    { id: 'linux-x64', platform: 'linux', arch: 'x64' },
    { id: 'darwin-x64', platform: 'darwin', arch: 'x64' },
    { id: 'darwin-arm64', platform: 'darwin', arch: 'arm64' },
]);
const hashPattern = /^[a-f0-9]{64}$/;
const commitPattern = /^[a-f0-9]{40}$/;
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function laneDefinition(id) {
    const lane = PLATFORM_LANES.find((candidate) => candidate.id === id);
    assert.ok(lane, 'Unavailable platform lane: ' + id);
    return lane;
}
export function laneFiles(version, id) {
    const lane = laneDefinition(id);
    const assets = releaseAssets(version).filter((name) => {
        if (lane.platform === 'win32') return name.endsWith('.exe') || name === 'download-run.ps1';
        if (lane.platform === 'darwin')
            return (
                name === `Diagnostic-Hub-macos-${lane.arch}.zip` || name === 'download-run-macos.sh'
            );
        return name === LINUX_ASSET || name === LINUX_ARCHIVE || name === 'download-run.sh';
    });
    const metadata = releaseMetadata(version).filter((name) => {
        if (lane.platform === 'win32')
            return name === 'build-info.json' || name === windowsSetupInfoName(WINDOWS_SETUP_ASSET);
        if (lane.platform === 'linux') return name === 'linux-build-info.json';
        return name === `macos-build-info-${lane.arch}.json`;
    });
    return [...assets.flatMap((name) => [name, name + '.sha256']), ...metadata].sort();
}
export function installerCases(id) {
    const common = [
        'install',
        'offline-launch',
        'busy-refusal',
        'repair',
        'update-distinct-version',
        'interrupted-recovery',
        'profile-report-preservation',
        'owned-integrations',
        'remove',
    ];
    if (id === 'linux-x64')
        return ['linux-folder', 'linux-appimage'].flatMap((layout) =>
            common.map((name) => layout + ':' + name),
        );
    return common.map(
        (name) => (id.startsWith('darwin') ? 'macos-bundle' : 'windows-nsis') + ':' + name,
    );
}
export function consumerCases(id) {
    if (id === 'win32-x64')
        return [
            'portable-runtime-identity',
            'portable-desktop',
            'portable-native-windows',
            'portable-host',
        ];
    if (id === 'linux-x64')
        return [
            'appimage-runtime-identity',
            'appimage-desktop',
            'appimage-native-windows',
            'archive-runtime-identity',
            'archive-desktop',
        ];
    return [
        'bundle-helper-installer',
        'installed-runtime-identity',
        'installed-desktop',
        'installed-native-windows',
    ];
}
export function producerFiles(version, scope) {
    if (scope.startsWith('desktop-')) return laneFiles(version, scope.slice('desktop-'.length));
    assert.ok(['web', 'gateway'].includes(scope), 'Unknown staged artifact producer scope.');
    const name = `Diagnostic-Hub-${scope === 'web' ? 'Web' : 'Gateway'}-${version}.${scope === 'web' ? 'zip' : 'tar.gz'}`;
    assert.ok(
        releaseAssets(version).includes(name),
        'Artifact scope is absent from the canonical release.',
    );
    return [name, name + '.sha256'];
}
export function producerCases(scope) {
    if (scope.startsWith('desktop-')) {
        laneDefinition(scope.slice('desktop-'.length));
        return ['desktop-production-runtime-profile', 'desktop-product-resource-qualification'];
    }
    if (scope === 'web')
        return [
            'web-archive-source-integrity',
            'web-chromium',
            'web-firefox',
            'web-webkit',
            'web-product-resource-qualification',
        ];
    assert.equal(scope, 'gateway');
    return [
        'gateway-archive-source-integrity',
        'gateway-production-runtime-profile',
        'gateway-product-resource-qualification',
    ];
}
export function validateProducerReceipt(receipt, expected) {
    assert.equal(receipt.schemaVersion, 2);
    assert.equal(receipt.kind, 'staged-artifact-producer');
    assert.equal(receipt.status, 'passed');
    assert.equal(receipt.scope, expected.scope);
    sameContext(receipt, expected);
    assert.equal(receipt.runId, expected.runId);
    assert.equal(receipt.runAttempt, expected.runAttempt);
    assert.ok(
        PLATFORM_LANES.some(
            (lane) =>
                lane.platform === receipt.runtime.platform && lane.arch === receipt.runtime.arch,
        ),
    );
    identity(receipt.runtime, receipt.runtime);
    if (expected.scope.startsWith('desktop-')) {
        const lane = laneDefinition(expected.scope.slice('desktop-'.length));
        assert.equal(receipt.runtime.platform, lane.platform);
        assert.equal(receipt.runtime.arch, lane.arch);
        assert.match(receipt.electronVersion, /^44\.5\.1$/);
    }
    validateArtifactRecords(receipt.artifacts, expected.artifacts);
    validateCases(receipt.cases, producerCases(expected.scope));
    assert.equal(
        receipt.qualificationScope,
        'full-product',
        'A component pass cannot close the final artifact gate.',
    );
    assert.match(receipt.runtimeProfileSHA256, hashPattern);
    validateStagedGCModes(receipt);
    if (expected.scope === 'web') {
        for (const engine of ['chromium', 'firefox', 'webkit']) {
            assert.ok(
                typeof receipt.browserVersions[engine] === 'string' &&
                    receipt.browserVersions[engine].length > 0,
            );
        }
    } else {
        assert.equal(receipt.optionalNativeAddon, 'absent');
        assert.match(receipt.loaderProvenanceSHA256, hashPattern);
    }
    const retained = new Set(
        receipt.cases.flatMap((item) => item.evidence.map((entry) => entry.sha256)),
    );
    for (const reference of [
        receipt.normalGC.policySHA256,
        receipt.forcedGC.policySHA256,
        receipt.runtimeProfileSHA256,
        receipt.normalGC.receiptSHA256,
        receipt.forcedGC.receiptSHA256,
        ...(expected.scope === 'web' ? [] : [receipt.loaderProvenanceSHA256]),
    ])
        assert.ok(
            retained.has(reference),
            'Referenced policy/runtime/soak evidence is not retained.',
        );
    return receipt;
}
/**
 * Publication boundary, unlike the summary-only schema validator above.
 * Retain the per-mode GC consumer. Additionally reconstruct every calibration pair,
 * signed policy, stock process scope, worker journal and normal parent closure.
 * Summary-only legacy receipts carry no authority.
 */
export async function verifyProducerEvidence(root, receipt, expected) {
    validateProducerReceipt(receipt, expected);
    await verifyEvidence(root, receipt.cases);
    const references = [
        ['normal GC policy', receipt.normalGC.policySHA256],
        ['forced GC policy', receipt.forcedGC.policySHA256],
        ['runtime profile', receipt.runtimeProfileSHA256],
        ['normal GC receipt', receipt.normalGC.receiptSHA256],
        ['forced GC receipt', receipt.forcedGC.receiptSHA256],
        ...(expected.scope === 'web'
            ? []
            : [['loader provenance', receipt.loaderProvenanceSHA256]]),
    ];
    assert.equal(
        new Set(references.map(([, hash]) => hash)).size,
        references.length,
        'Policy/runtime/GC/loader evidence roles must not reuse the same payload.',
    );
    for (const [role, hash] of references) {
        const paths = new Set(
            receipt.cases
                .flatMap((item) => item.evidence)
                .filter((entry) => entry.sha256 === hash)
                .map((entry) => entry.path),
        );
        assert.equal(paths.size, 1, 'Missing or ambiguous retained ' + role + ' evidence.');
    }
    if (expected.scope === 'web' && receipt.shipping?.contract !== shippingContract) {
        const base = await realpath(root);
        await consumeFinalWebStartupEvidence(receipt, expected, async (relative, maximum) => {
            const file = path.join(base, relative);
            assert.equal(await realpath(file), file, 'Aliased retained web evidence path.');
            return readBoundedJSON(file, maximum);
        });
    }
    const gcBase = await realpath(root);
    await consumeStagedGCEvidence(receipt, expected, async (relative, maximum) => {
        const file = path.join(gcBase, relative);
        assert.equal(await realpath(file), file, 'Aliased retained GC evidence path.');
        return readBoundedReceiptBytes(file, maximum);
    });
    assert.equal(
        receipt.shipping?.contract,
        shippingContract,
        'Full-product evidence blocked: authoritative final-artifact observations and independent policy reviews are required.',
    );
    const read = async (relative, maximum) => {
        const file = path.join(gcBase, safeEvidencePath(relative));
        assert.equal(await realpath(file), file, 'Aliased product evidence path.');
        return readBoundedReceiptBytes(file, maximum);
    };
    return replayProductProof(receipt, expected, read);
}
function sameContext(actual, expected) {
    for (const key of ['version', 'sourceCommit', 'sourceTree'])
        assert.equal(
            actual[key],
            expected[key],
            'Qualification ' + key + ' differs from final source.',
        );
    assert.match(actual.sourceCommit, commitPattern);
    assert.match(actual.sourceTree, commitPattern);
}
function identity(actual, expected) {
    assert.equal(actual.platform, expected.platform);
    assert.equal(actual.arch, expected.arch);
    assert.equal(typeof actual.osRelease, 'string');
    assert.ok(actual.osRelease.length > 0 && actual.osRelease.length < 256);
    assert.match(actual.node, /^24\./, 'Use the qualified Node24 observer runtime.');
    assert.match(actual.executableSHA256, hashPattern);
    const nativePath = expected.platform === 'win32' ? path.win32 : path.posix;
    assert.ok(
        nativePath.isAbsolute(actual.executable),
        'Actual observer executable path is required.',
    );
}
export function validateArtifactRecords(actual, expected) {
    assert.ok(Array.isArray(actual));
    assert.deepEqual(
        actual.map((item) => item.name).sort(),
        expected.map((item) => item.name).sort(),
        'Missing, duplicate or foreign qualified artifact.',
    );
    for (const wanted of expected) {
        const item = actual.find((candidate) => candidate.name === wanted.name);
        assert.deepEqual(
            item,
            wanted,
            'Artifact bytes differ from native qualification: ' + wanted.name,
        );
        assert.match(item.sha256, hashPattern);
        assert.ok(Number.isSafeInteger(item.bytes) && item.bytes > 0);
    }
}
export function validateCases(cases, required) {
    assert.ok(Array.isArray(cases));
    assert.deepEqual(
        cases.map((item) => item.id).sort(),
        [...required].sort(),
        'Required native cases are missing, duplicated or substituted.',
    );
    for (const item of cases) {
        assert.equal(
            item.status,
            'passed',
            'Unrun, unsupported, skipped or failed cases block publication.',
        );
        assert.equal(item.exitCode, 0);
        assert.equal(item.signal, null, 'A signalled or unknown exit is not a pass.');
        assert.ok(
            Array.isArray(item.command) &&
                item.command.length > 0 &&
                item.command.every((part) => typeof part === 'string' && part.length > 0),
        );
        assert.ok(
            Array.isArray(item.evidence) && item.evidence.length > 0,
            'A success label without evidence is not qualification.',
        );
        for (const evidence of item.evidence) {
            assert.equal(typeof evidence.path, 'string');
            assert.ok(
                evidence.path.length > 0 &&
                    !path.win32.isAbsolute(evidence.path) &&
                    !path.posix.isAbsolute(evidence.path) &&
                    !evidence.path.split(/[\\/]/).includes('..'),
            );
            assert.match(evidence.sha256, hashPattern);
            assert.ok(Number.isSafeInteger(evidence.bytes) && evidence.bytes > 0);
        }
    }
}
/** Metadata only. Native admission must also call verifyInstallerEvidence at its IO boundary. */
export function validateInstallerReceipt(receipt, expected) {
    assert.equal(
        receipt.schemaVersion,
        2,
        'Installer receipts require run-bound evidence version 2.',
    );
    assert.equal(receipt.kind, 'native-installer-lifecycle');
    assert.equal(receipt.status, 'passed');
    sameContext(receipt, expected);
    validateInstallerRun(receipt, expected);
    const lane = laneDefinition(expected.lane);
    assert.equal(receipt.lane, lane.id);
    identity(receipt.runtime, lane);
    validateArtifactRecords(receipt.artifacts, expected.artifacts);
    const cases = installerCases(lane.id);
    const offlineCase = 'windows-nsis:offline-launch';
    // Windows NSIS offline launch is optional. Validate its evidence when supplied.
    const offlineOptional =
        lane.id === 'win32-x64' &&
        Array.isArray(receipt.cases) &&
        !receipt.cases.some((item) => item.id === offlineCase);
    validateCases(
        receipt.cases,
        offlineOptional ? cases.filter((id) => id !== offlineCase) : cases,
    );
    validateInstallerReferences(receipt, expected);
    assert.ok(
        receipt.review &&
            typeof receipt.review.reviewer === 'string' &&
            receipt.review.reviewer.trim().length > 0,
        'Independent installer review is required.',
    );
    assert.ok(Number.isFinite(Date.parse(receipt.review.reviewedAt)));
    return receipt;
}
/** Metadata validation alone never admits an installer. Both ingress and readback use this. */
export async function verifyInstallerEvidence(root, rawReceipt, rawExpected) {
    const receipt = structuredClone(rawReceipt),
        expected = structuredClone(rawExpected);
    validateInstallerReceipt(receipt, expected);
    for (const item of receipt.cases) for (const ref of item.evidence) safeEvidencePath(ref.path);
    await verifyEvidence(root, receipt.cases);
    const base = await realpath(root);
    const read = async (relative, maximum) => {
        const file = path.join(base, safeEvidencePath(relative));
        assert.equal(await realpath(file), file, 'Aliased installer lifecycle evidence.');
        return readBoundedReceiptBytes(file, maximum);
    };
    await consumeInstallerLifecycleEvidence(receipt, expected, read);
    return replayReviewedInstaller(receipt, expected, read);
}
/** Fixed consumer cases, never an association selected by an input identity's asset field. */
export function nativeRuntimeBindings(id) {
    const lane = laneDefinition(id);
    if (lane.platform === 'linux')
        return Object.freeze({
            'appimage-runtime-identity': LINUX_ASSET,
            'archive-runtime-identity': LINUX_ARCHIVE,
        });
    return Object.freeze(
        lane.platform === 'win32'
            ? { 'portable-runtime-identity': 'Diagnostic-Hub.exe' }
            : { 'installed-runtime-identity': `Diagnostic-Hub-macos-${lane.arch}.zip` },
    );
}
/** Validate observations emitted by staged-artifact-native.mts; no execution/authentication claim. */
export function validateNativeRuntimeIdentity(actual, expected) {
    const lane = laneDefinition(expected.lane);
    const bindings = nativeRuntimeBindings(lane.id);
    assert.ok(Object.hasOwn(bindings, expected.caseId), 'Unknown native runtime identity case.');
    assert.equal(
        actual.asset,
        bindings[expected.caseId],
        'Runtime identity belongs to a different staged asset.',
    );
    assert.equal(actual.packaged, true, 'Development bundles cannot qualify staged assets.');
    assert.equal(actual.version, expected.version);
    assert.equal(actual.platform, lane.platform);
    assert.equal(actual.arch, lane.arch);
    const nativePath = lane.platform === 'win32' ? path.win32 : path.posix;
    for (const field of ['executable', 'asar'])
        assert.ok(
            typeof actual[field] === 'string' && nativePath.isAbsolute(actual[field]),
            'Actual packaged ' + field + ' path is required.',
        );
    assert.equal(nativePath.basename(actual.asar), 'app.asar');
    assert.match(actual.executableSHA256, hashPattern);
    assert.match(actual.asarSHA256, hashPattern);
    assert.match(actual.versions.electron, /^44\.5\.1$/);
    assert.match(actual.versions.node, /^24\./);
    assert.ok(typeof actual.versions.chrome === 'string' && actual.versions.chrome.length > 0);
    assert.ok(
        Number.isSafeInteger(actual.rendererPID) && actual.rendererPID > 0,
        'An observed renderer PID is required.',
    );
    for (const field of ['contextsSeparated', 'pageNodeAbsent', 'osSandboxed', 'sandbox'])
        assert.equal(actual[field], true, 'Missing or failed native observation: ' + field);
    return actual;
}
/** Retained JSON must match the summary for this fixed case, not whichever asset it claims. */
export function validateRetainedRuntimeIdentity(actual, receipt, expected, caseId) {
    validateNativeRuntimeIdentity(actual, { ...expected, caseId });
    if (requiresStagedMacRuntimeBinding(expected))
        validateStagedMacRuntimeBinding(actual, expected, receipt);
    const asset = nativeRuntimeBindings(expected.lane)[caseId];
    const summaries = receipt.applications.filter((app) => app.asset === asset);
    assert.equal(summaries.length, 1, 'Require one summary for the staged runtime case.');
    assert.deepEqual(
        actual,
        summaries[0],
        'Native identity summary differs from its actual retained observation.',
    );
    return actual;
}
export function validatePlatformReceipt(receipt, expected) {
    assert.equal(receipt.schemaVersion, 1);
    assert.equal(receipt.kind, 'staged-native-consumer');
    assert.equal(receipt.status, 'passed');
    sameContext(receipt, expected);
    assert.equal(receipt.lane, expected.lane);
    const lane = laneDefinition(expected.lane);
    identity(receipt.runtime, lane);
    assert.equal(receipt.runId, expected.runId, 'Receipts must come from this publication run.');
    assert.equal(
        receipt.runAttempt,
        expected.runAttempt,
        'A previous attempt cannot qualify rebuilt bytes.',
    );
    validateArtifactRecords(receipt.artifacts, expected.artifacts);
    validateCases(receipt.cases, consumerCases(lane.id));
    assert.ok(
        Array.isArray(receipt.applications) &&
            receipt.applications.length === (lane.platform === 'linux' ? 2 : 1),
    );
    const applicationAssets =
        lane.platform === 'linux'
            ? ['Diagnostic-Hub-linux-x64.AppImage', 'Diagnostic-Hub-linux-x64.tar.gz']
            : lane.platform === 'win32'
              ? ['Diagnostic-Hub.exe']
              : [`Diagnostic-Hub-macos-${lane.arch}.zip`];
    assert.deepEqual(
        receipt.applications.map((app) => app.asset).sort(),
        applicationAssets.sort(),
        'Every staged application must have its own actual runtime identity.',
    );
    for (const [caseId, asset] of Object.entries(nativeRuntimeBindings(lane.id))) {
        const actual = receipt.applications.find((app) => app.asset === asset);
        validateNativeRuntimeIdentity(actual, { version: expected.version, lane: lane.id, caseId });
        if (requiresStagedMacRuntimeBinding(expected))
            validateStagedMacRuntimeBinding(actual, expected, receipt);
    }
    for (const item of receipt.cases.filter((entry) => entry.id.endsWith('runtime-identity')))
        assert.ok(
            item.evidence.some((entry) => entry.path === `${lane.id}/${item.id}.json`),
            'Actual packaged runtime identity JSON is required.',
        );
    if (includesWindowsSetup(expected.version)) {
        validateInstallerReceipt(receipt.installer, expected);
        assert.match(receipt.installerReceiptSHA256, hashPattern);
        validateProducerReceipt(receipt.product, { ...expected, scope: 'desktop-' + lane.id });
        assert.match(receipt.productReceiptSHA256, hashPattern);
    }
    return receipt;
}
export async function hashFile(file, name = path.basename(file)) {
    const before = await lstat(file);
    assert.ok(
        before.isFile() && !before.isSymbolicLink() && before.nlink === 1,
        'Qualification requires regular single-link files: ' + name,
    );
    const hash = createHash('sha256');
    let bytes = 0;
    for await (const chunk of createReadStream(file)) {
        bytes += chunk.length;
        hash.update(chunk);
    }
    const after = await lstat(file);
    assert.ok(
        before.dev === after.dev &&
            before.ino === after.ino &&
            before.size === bytes &&
            after.size === bytes &&
            before.mtimeMs === after.mtimeMs &&
            before.ctimeMs === after.ctimeMs,
        'File changed during qualification: ' + name,
    );
    return { name, bytes, sha256: hash.digest('hex') };
}
export async function verifyEvidence(root, cases) {
    const base = await realpath(root);
    for (const item of cases)
        for (const evidence of item.evidence) {
            const file = path.resolve(base, evidence.path);
            const relative = path.relative(base, await realpath(file));
            assert.ok(
                relative && !relative.startsWith('..') && !path.isAbsolute(relative),
                'Evidence escapes its receipt root.',
            );
            assert.deepEqual(await hashFile(file, evidence.path), {
                name: evidence.path,
                bytes: evidence.bytes,
                sha256: evidence.sha256,
            });
        }
}
