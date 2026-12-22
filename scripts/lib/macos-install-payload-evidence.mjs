import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { macAsset, macManifest, validateMacManifest } from './macos-release.mjs';
import { validateMacInstalledPayloadSample } from './macos-payload-identity.mjs';

export const caseId = 'macos-bundle:install';
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const keys = (object, expected) => {
    assert.ok(object && typeof object === 'object' && !Array.isArray(object));
    assert.deepEqual(Object.keys(object).sort(), [...expected].sort());
};
function shipping(expected, name) {
    const records = expected.artifacts.filter((row) => row.name === name);
    assert.equal(records.length, 1, 'Missing independently selected Mac artifact.');
    const [record] = records;
    keys(record, ['name', 'bytes', 'sha256']);
    assert.ok(Number.isSafeInteger(record.bytes) && record.bytes > 0);
    assert.match(record.sha256, /^[a-f0-9]{64}$/);
    return record;
}

/** Represents a clean, fixture-mediated native installation, not offline launch,
 * process retirement, independent attestation or final release admission. */
export function inspectMacInstallPayload(observation, item, expected) {
    keys(observation, [
        'kind',
        'initialBundleAbsent',
        'installMode',
        'helper',
        'archiveInput',
        'helperReturn',
        'shippingBuildInfo',
        'installedPayload',
    ]);
    assert.equal(item.id, caseId);
    assert.equal(observation.kind, 'macos-helper-install-payload/v1');
    assert.ok(['darwin-arm64', 'darwin-x64'].includes(expected.lane));
    const arch = expected.lane.slice(7);
    const archive = shipping(expected, macAsset(arch));
    const manifest = shipping(expected, macManifest(arch));
    const helper = shipping(expected, 'download-run-macos.sh');
    assert.deepEqual(observation.archiveInput, archive);
    assert.deepEqual(observation.helper, helper);
    assert.equal(observation.initialBundleAbsent, true);
    assert.equal(observation.installMode, 'fixture-mediated-no-launch');
    assert.deepEqual(observation.helperReturn, { exitCode: 0, signal: null, error: null });
    const info = observation.shippingBuildInfo;
    // package-macos.mjs writes exact two-space + LF canonical bytes.
    const bytes = Buffer.from(JSON.stringify(info, null, 2) + '\n');
    assert.ok(bytes.length <= 65536);
    assert.equal(bytes.length, manifest.bytes);
    assert.equal(hash(bytes), manifest.sha256, 'Build info differs from selected shipping bytes.');
    validateMacManifest(info, {
        arch,
        version: expected.version,
        commit: expected.sourceCommit,
        sha256: archive.sha256,
    });
    assert.ok(info.payloadIdentity);
    validateMacInstalledPayloadSample(observation.installedPayload, {
        caseId,
        version: expected.version,
        sourceCommit: expected.sourceCommit,
        sourceTree: expected.sourceTree,
        archive,
        payloadIdentity: info.payloadIdentity,
    });
    return 'shipping-payload-and-fixture-install-consistent-unqualified';
}
