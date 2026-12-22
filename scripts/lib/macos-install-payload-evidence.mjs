import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { macAsset, macManifest, validateMacManifest } from './macos-release.mjs';
import {
    validateMacInstalledPayloadSample,
    validateMacPayloadIdentity,
} from './macos-payload-identity.mjs';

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
    assert.equal(observation.initialBundleAbsent, true);
    inspectMacFixturePayload(observation, caseId, expected);
    return 'shipping-payload-and-fixture-install-consistent-unqualified';
}

function inspectMacFixturePayload(observation, observedCaseId, expected) {
    assert.ok(['darwin-arm64', 'darwin-x64'].includes(expected.lane));
    const arch = expected.lane.slice(7);
    const archive = shipping(expected, macAsset(arch));
    const manifest = shipping(expected, macManifest(arch));
    const helper = shipping(expected, 'download-run-macos.sh');
    assert.deepEqual(observation.archiveInput, archive);
    assert.deepEqual(observation.helper, helper);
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
        caseId: observedCaseId,
        version: expected.version,
        sourceCommit: expected.sourceCommit,
        sourceTree: expected.sourceTree,
        archive,
        payloadIdentity: info.payloadIdentity,
    });
}

export const repairCaseId = 'macos-bundle:repair';
export const repairMarker = 'Contents/Resources/hub-repair-witness-marker.txt';
export const repairMarkerText = 'Hub installer fixture repair marker\n';
export const repairProfileText = 'user data';
const validToken = (value) => assert.match(value, /^(?:0|[1-9][0-9]{0,23}):[1-9][0-9]{0,23}$/);

export function inspectMacRepairPayload(observation, item, expected) {
    keys(observation, [
        'kind',
        'installMode',
        'helper',
        'archiveInput',
        'helperReturn',
        'shippingBuildInfo',
        'installedPayload',
        'preRepair',
        'replacedBundle',
        'marker',
        'externalProfile',
        'releaseAcceptance',
    ]);
    assert.equal(item.id, repairCaseId);
    assert.equal(observation.kind, 'macos-helper-repair-payload/v1');
    assert.equal(observation.releaseAcceptance, false);
    inspectMacFixturePayload(observation, repairCaseId, expected);

    const { preRepair, replacedBundle, marker, externalProfile } = observation;
    const stock = observation.shippingBuildInfo.payloadIdentity;
    keys(preRepair, ['inventory', 'withoutMarker']);
    validateMacPayloadIdentity(preRepair.inventory);
    validateMacPayloadIdentity(preRepair.withoutMarker, stock);
    assert.notEqual(preRepair.inventory.inventorySHA256, stock.inventorySHA256);
    for (const key of ['executableSHA256', 'asarSHA256'])
        assert.equal(preRepair.inventory[key], stock[key]);
    assert.equal(preRepair.inventory.entries, stock.entries + 1);
    assert.equal(preRepair.inventory.files, stock.files + 1);
    assert.equal(preRepair.inventory.bytes, stock.bytes + Buffer.byteLength(repairMarkerText));
    assert.deepEqual(marker, {
        path: repairMarker,
        kind: 'file',
        mode: 0o600,
        bytes: Buffer.byteLength(repairMarkerText),
        sha256: hash(repairMarkerText),
        absentAfter: true,
    });
    keys(replacedBundle, ['before', 'after']);
    for (const token of Object.values(replacedBundle)) validToken(token);
    assert.equal(replacedBundle.before.split(':')[0], replacedBundle.after.split(':')[0]);
    assert.notEqual(replacedBundle.before, replacedBundle.after);
    keys(externalProfile, ['before', 'after']);
    for (const record of Object.values(externalProfile)) {
        keys(record, ['path', 'token', 'bytes', 'sha256']);
        assert.equal(record.path, 'user-data/preserved.txt');
        validToken(record.token);
        assert.equal(record.bytes, Buffer.byteLength(repairProfileText));
        assert.equal(record.sha256, hash(repairProfileText));
    }
    assert.deepEqual(externalProfile.before, externalProfile.after);
    return 'shipping-payload-and-fixture-repair-consistent-unqualified';
}

export const updateCaseId = 'macos-bundle:update-distinct-version';
export function inspectMacDistinctUpdate(o, item, expected) {
    keys(o, [
        'kind',
        'installMode',
        'helper',
        'archiveInput',
        'helperReturn',
        'shippingBuildInfo',
        'installedPayload',
        'future',
        'bundle',
        'externalProfile',
        'releaseAcceptance',
    ]);
    assert.equal(item.id, updateCaseId);
    assert.equal(o.kind, 'macos-helper-update-distinct-version/v1');
    assert.equal(o.releaseAcceptance, false);
    inspectMacFixturePayload(o, updateCaseId, expected);
    const selection = expected.futureMacSelection;
    keys(selection, [
        'sourceCommit',
        'sourceTree',
        'baseVersion',
        'futureVersion',
        'sourceMode',
        'archive',
        'manifest',
    ]);
    assert.equal(selection.sourceCommit, expected.sourceCommit);
    assert.equal(selection.sourceTree, expected.sourceTree);
    assert.equal(selection.baseVersion, expected.version);
    assert.equal(selection.sourceMode, 'same-source-version-only-diagnostic');
    const parts = expected.version.split('.');
    assert.match(expected.version, /^\d+\.\d+\.\d+$/);
    const patch = Number(parts[2]);
    assert.ok(Number.isSafeInteger(patch + 1));
    assert.equal(
        selection.futureVersion,
        parts
            .slice(0, 2)
            .concat(patch + 1)
            .join('.'),
    );
    assert.notEqual(selection.archive.sha256, o.archiveInput.sha256);
    keys(o.future, [
        'installMode',
        'helper',
        'archiveInput',
        'helperReturn',
        'shippingBuildInfo',
        'installedPayload',
    ]);
    inspectMacFixturePayload(o.future, updateCaseId, {
        ...expected,
        version: selection.futureVersion,
        artifacts: [
            shipping(expected, 'download-run-macos.sh'),
            selection.archive,
            selection.manifest,
        ],
    });
    assert.notEqual(
        o.future.installedPayload.payloadIdentity.inventorySHA256,
        o.installedPayload.payloadIdentity.inventorySHA256,
    );
    keys(o.bundle, ['before', 'after', 'localRetainedStages']);
    assert.deepEqual(o.bundle.localRetainedStages, []);
    for (const [row, version] of [
        [o.bundle.before, expected.version],
        [o.bundle.after, selection.futureVersion],
    ]) {
        keys(row, ['token', 'plistVersion', 'asarVersion']);
        validToken(row.token);
        assert.equal(row.asarVersion, version);
        assert.equal(row.plistVersion, version);
    }
    assert.equal(o.bundle.before.token.split(':')[0], o.bundle.after.token.split(':')[0]);
    assert.notEqual(o.bundle.before.token, o.bundle.after.token);
    keys(o.externalProfile, ['before', 'after']);
    for (const row of Object.values(o.externalProfile)) {
        keys(row, ['token', 'bytes', 'sha256']);
        validToken(row.token);
        assert.equal(row.bytes, Buffer.byteLength(repairProfileText));
        assert.equal(row.sha256, hash(repairProfileText));
    }
    assert.deepEqual(o.externalProfile.after, o.externalProfile.before);
    return 'shipping-baseline-and-diagnostic-distinct-version-update-consistent-unqualified';
}

export const busyCaseId = 'macos-bundle:busy-refusal';
export const ordinaryBusyKind = 'macos-helper-ordinary-owned-busy-payload/v1';
export const busyError = 'Diagnostic Hub: Quit Diagnostic Hub before installing or updating.\n';

export function inspectMacBusyPayload(o, item, expected) {
    const ordinary = o?.kind === ordinaryBusyKind;
    keys(o, [
        ...(ordinary ? ['offlineQualified', 'rendererClosedBeforeQuit'] : []),
        'kind',
        'installMode',
        'helper',
        'archiveInput',
        'helperReturn',
        'shippingBuildInfo',
        'installedPayload',
        'busyReturn',
        'held',
        'afterRefusal',
        'closed',
        'bundle',
        'externalProfile',
        'releaseAcceptance',
    ]);
    assert.equal(item.id, busyCaseId);
    if (ordinary) {
        assert.equal(o.offlineQualified, false);
        assert.equal(o.rendererClosedBeforeQuit, true);
    } else assert.equal(o.kind, 'macos-helper-busy-owned-payload/v1');
    assert.equal(o.releaseAcceptance, false);
    inspectMacFixturePayload(o, busyCaseId, expected);
    assert.deepEqual(o.busyReturn, {
        exitCode: 1,
        signal: null,
        error: null,
        stderr: busyError,
        stdout: '',
    });
    const stock = o.shippingBuildInfo.payloadIdentity;
    for (const held of [o.held, o.afterRefusal]) {
        keys(held, [
            'pid',
            'kernelHandlePids',
            'exitObserved',
            'closeObserved',
            'quitIntent',
            'packagedAppIdentity',
            'profileBound',
        ]);
        assert.ok(Number.isSafeInteger(held.pid) && held.pid > 1);
        assert.deepEqual(held.kernelHandlePids, [held.pid]);
        assert.equal(held.exitObserved, false);
        assert.equal(held.closeObserved, false);
        assert.equal(held.quitIntent, false);
        assert.equal(held.packagedAppIdentity, true);
        assert.equal(held.profileBound, true);
    }
    assert.deepEqual(o.held, o.afterRefusal);
    keys(o.closed, [
        'pid',
        'exitObserved',
        'closeObserved',
        'exitCode',
        'signal',
        'quitIntent',
        'quitScheduledAck',
        'quitComplete',
        'stdoutComplete',
        'stderrComplete',
        'mainTransportClosed',
        'rendererTransportClosed',
        'remainingRelatedPids',
    ]);
    assert.deepEqual(o.closed, {
        pid: o.held.pid,
        exitObserved: true,
        closeObserved: true,
        exitCode: 0,
        signal: null,
        quitIntent: true,
        quitScheduledAck: true,
        quitComplete: true,
        stdoutComplete: true,
        stderrComplete: true,
        mainTransportClosed: true,
        rendererTransportClosed: true,
        remainingRelatedPids: [],
    });
    for (const key of ['before', 'refused', 'closed']) {
        const value = o.bundle[key];
        keys(value, ['token', 'payloadIdentity']);
        validToken(value.token);
        validateMacPayloadIdentity(value.payloadIdentity, stock);
        assert.deepEqual(value, o.bundle.before);
    }
    keys(o.bundle, ['before', 'refused', 'closed']);
    keys(o.externalProfile, ['before', 'refused', 'closed']);
    for (const value of Object.values(o.externalProfile)) {
        keys(value, ['path', 'token', 'bytes', 'sha256']);
        validToken(value.token);
        assert.deepEqual(value, {
            path: 'user-data/preserved.txt',
            token: o.externalProfile.before.token,
            bytes: Buffer.byteLength(repairProfileText),
            sha256: hash(repairProfileText),
        });
    }
    return ordinary
        ? 'shipping-payload-and-ordinary-owned-busy-refusal-consistent-no-offline-proof'
        : 'shipping-payload-and-owned-busy-refusal-consistent-unqualified';
}
