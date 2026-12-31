import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { WINDOWS_SETUP_ASSET } from './windows-setup-release.mjs';
import {
    inspectWindowsDistinctUpdate,
    readWindowsDistinctUpdateEvidence,
    WINDOWS_DISTINCT_UPDATE_CASE,
    WINDOWS_DISTINCT_UPDATE_KIND,
} from './windows-distinct-update-evidence.mjs';
import {
    inspectWindowsNativeLifecycle,
    readWindowsNativeRecords,
    inspectWindowsNativeOwnedLifecycle,
    readWindowsNativeOwnedRecords,
    inspectWindowsNativeOwnedSiblingLifecycle,
    readWindowsNativeOwnedSiblingRecords,
} from './windows-native-lifecycle.mjs';
import {
    inspectMacOfflineDirectChild,
    inspectMacOfflinePayload,
    MAC_OFFLINE_PROCESS_OBSERVATION,
    readMacOfflineProcessObservation,
    readMacOfflineRecords,
} from './macos-offline-lifecycle.mjs';

import {
    LINUX_FOLDER_CASES,
    inspectLinuxFolderInstaller,
} from './linux-folder-installer-lifecycle.mjs';
import { readLinuxFolderUpdateEvidence } from './linux-folder-update-evidence.mjs';
import {
    inspectMacInterruptedRepair,
    interruptedRepairCase,
    interruptedRepairKind,
    interruptedRepairRecords,
    readMacInterruptedRepair,
} from './macos-interrupted-repair-evidence.mjs';
import { MAC_ARCHES, macManifest } from './macos-release.mjs';
import {
    inspectMacInstallPayload,
    inspectMacDistinctUpdate,
    updateCaseId,
    inspectMacBusyPayload,
    busyCaseId,
    ordinaryBusyKind,
    inspectMacRepairPayload,
    repairCaseId,
} from './macos-install-payload-evidence.mjs';

export const INSTALLER_CASE_LIMIT = 128 * 1024;
const hashPattern = /^[a-f0-9]{64}$/;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const keys = (value, wanted) => {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value));
    assert.deepEqual(Object.keys(value).sort(), [...wanted].sort());
};
export function validateInstallerRun(receipt, expected) {
    for (const key of ['runId', 'runAttempt']) {
        for (const value of [receipt[key], expected[key]])
            assert.ok(
                typeof value === 'string' && /^[1-9][0-9]{0,31}$/.test(value),
                'Missing or invalid installer ' + key,
            );
        assert.equal(receipt[key], expected[key], 'Installer evidence belongs to another ' + key);
    }
}
function macBuildInfoReferences(expected) {
    const lane = expected?.lane;
    const arch = lane?.slice('darwin-'.length);
    if (lane !== 'darwin-' + arch || !MAC_ARCHES.includes(arch)) return new Map();
    const name = macManifest(arch);
    const manifests = expected.artifacts.filter((row) => row.name === name);
    if (manifests.length !== 1) return new Map();
    const [{ bytes, sha256 }] = manifests;
    const record = (path) => ({ path, bytes, sha256 });
    return new Map([
        ['macos-bundle:offline-launch', record('evidence/' + name)],
        [interruptedRepairCase, record(interruptedRepairRecords(lane).manifest.file)],
    ]);
}

/** Case records remain unique. Each declared Mac case can retain its own copy of the
 * independently pinned shipping build-info used to validate that case's payload. */
export function validateInstallerReferences(receipt, expected) {
    const buildInfo = macBuildInfoReferences(expected);
    const paths = new Set(),
        hashes = new Map();
    for (const item of receipt.cases) {
        keys(item.lifecycleEvidence, ['path', 'bytes', 'sha256']);
        assert.ok(
            Number.isSafeInteger(item.lifecycleEvidence.bytes) && item.lifecycleEvidence.bytes > 0,
        );
        assert.match(item.lifecycleEvidence.sha256, hashPattern);
        assert.equal(item.lifecycleEvidence.path, 'cases/' + item.id.replace(':', '/') + '.json');
        assert.ok(item.lifecycleEvidence.bytes <= INSTALLER_CASE_LIMIT);
        assert.equal(
            item.evidence.filter(
                (entry) =>
                    entry.path === item.lifecycleEvidence.path &&
                    entry.bytes === item.lifecycleEvidence.bytes &&
                    entry.sha256 === item.lifecycleEvidence.sha256,
            ).length,
            1,
        );
        for (const entry of item.evidence) {
            const declared = buildInfo.get(item.id);
            const sharedInput =
                declared !== undefined &&
                declared.path === entry.path &&
                declared.bytes === entry.bytes &&
                declared.sha256 === entry.sha256;
            assert.ok(
                !paths.has(entry.path) &&
                    (!hashes.has(entry.sha256) || (sharedInput && hashes.get(entry.sha256))),
                'Installer cases must not reuse evidence paths or content.',
            );
            paths.add(entry.path);
            hashes.set(entry.sha256, sharedInput);
        }
    }
}
function packageName(lane, caseId) {
    if (lane === 'win32-x64') return WINDOWS_SETUP_ASSET;
    if (lane.startsWith('darwin-')) return 'Diagnostic-Hub-macos-' + lane.slice(7) + '.zip';
    assert.equal(lane, 'linux-x64');
    return caseId.startsWith('linux-folder:')
        ? 'Diagnostic-Hub-linux-x64.tar.gz'
        : 'Diagnostic-Hub-linux-x64.AppImage';
}
/** Versioned semantic projection, not a producer, provenance authenticator or pass issuer. */
export function inspectInstallerCaseObservation(value, item, expected) {
    keys(value, [
        'schemaVersion',
        'kind',
        'version',
        'sourceCommit',
        'sourceTree',
        'runId',
        'runAttempt',
        'lane',
        'caseId',
        'package',
        'observation',
    ]);
    assert.equal(value.schemaVersion, 1);
    assert.equal(value.kind, 'installer-case-observation');
    validateInstallerRun(value, expected);
    for (const key of ['version', 'sourceCommit', 'sourceTree', 'lane'])
        assert.equal(value[key], expected[key]);
    assert.equal(value.caseId, item.id);
    const name = packageName(expected.lane, item.id);
    const packages = expected.artifacts.filter((entry) => entry.name === name);
    assert.equal(packages.length, 1, 'Missing exact installer package binding.');
    assert.deepEqual(value.package, packages[0], 'Installer case belongs to a different package.');
    assert.match(value.package.sha256, hashPattern);
    if (
        expected.lane.startsWith('darwin-') &&
        value.observation?.kind === 'macos-native-action/v1'
    ) {
        keys(value.observation, ['kind', 'action', 'installedPayload']);
        assert.equal(value.observation.action.id, item.id);
        assert.equal(value.observation.action.status, 'verified');
        assert.equal(value.observation.installedPayload.caseId, item.id);
        assert.deepEqual(value.observation.installedPayload.archive, value.package);
        return 'macos-native-action-requires-complete-replay';
    }
    if (
        expected.lane === 'win32-x64' &&
        item.id.startsWith('windows-nsis:') &&
        item.id !== WINDOWS_DISTINCT_UPDATE_CASE &&
        item.id !== 'windows-nsis:offline-launch' &&
        value.observation?.kind === 'windows-setup-action/v1'
    ) {
        keys(value.observation, ['kind', 'caseId', 'carrier', 'details']);
        assert.equal(value.observation.caseId, item.id);
        assert.match(value.observation.carrier, /^[1-9][0-9]{0,31}$/);
        assert.ok(value.observation.details && Object.keys(value.observation.details).length > 0);
        return 'windows-setup-action-requires-complete-replay';
    }
    if (
        expected.lane === 'linux-x64' &&
        item.id.startsWith('linux-appimage:') &&
        value.observation?.kind === 'linux-managed-action/v1'
    ) {
        keys(value.observation, ['kind', 'caseId', 'source', 'details']);
        assert.equal(value.observation.caseId, item.id);
        assert.match(value.observation.source.sha256, hashPattern);
        assert.ok(value.observation.details && Object.keys(value.observation.details).length > 0);
        return 'linux-managed-action-requires-complete-replay';
    }
    if (
        expected.lane === 'linux-x64' &&
        Object.hasOwn(LINUX_FOLDER_CASES, item.id) &&
        value.observation?.kind === LINUX_FOLDER_CASES[item.id]
    )
        return inspectLinuxFolderInstaller(value.observation, item, expected);
    if (
        expected.lane.startsWith('darwin-') &&
        item.id === 'macos-bundle:install' &&
        value.observation?.kind === 'macos-helper-install-payload/v1'
    )
        return inspectMacInstallPayload(value.observation, item, expected);
    if (
        expected.lane.startsWith('darwin-') &&
        item.id === repairCaseId &&
        value.observation?.kind === 'macos-helper-repair-payload/v1'
    )
        return inspectMacRepairPayload(value.observation, item, expected);
    if (
        expected.lane.startsWith('darwin-') &&
        item.id === updateCaseId &&
        value.observation?.kind === 'macos-helper-update-distinct-version/v1'
    )
        return inspectMacDistinctUpdate(value.observation, item, expected);
    if (
        expected.lane.startsWith('darwin-') &&
        item.id === busyCaseId &&
        (value.observation?.kind === 'macos-helper-busy-owned-payload/v1' ||
            value.observation?.kind === ordinaryBusyKind)
    )
        return inspectMacBusyPayload(value.observation, item, expected);
    if (expected.lane.startsWith('darwin-') && item.id === 'macos-bundle:offline-launch')
        return value.observation?.kind === 'macos-owned-offline-launch/v2'
            ? inspectMacOfflinePayload(value.observation, item, expected)
            : inspectMacOfflineDirectChild(value.observation, expected);
    if (
        expected.lane.startsWith('darwin-') &&
        item.id === interruptedRepairCase &&
        value.observation?.kind === interruptedRepairKind
    )
        return inspectMacInterruptedRepair(value.observation, item, expected);
    if (
        expected.lane === 'win32-x64' &&
        item.id === 'windows-nsis:offline-launch' &&
        value.observation?.kind === 'windows-native-readonly-consistency/v1'
    )
        return inspectWindowsNativeLifecycle(value.observation, item, expected);
    if (
        expected.lane === 'win32-x64' &&
        item.id === 'windows-nsis:offline-launch' &&
        value.observation?.kind === 'windows-native-owned-runtime/v1'
    )
        return inspectWindowsNativeOwnedLifecycle(value.observation, item, expected);
    if (
        expected.lane === 'win32-x64' &&
        item.id === 'windows-nsis:offline-launch' &&
        value.observation?.kind === 'windows-native-owned-runtime/v2'
    )
        return inspectWindowsNativeOwnedSiblingLifecycle(value.observation, item, expected);
    if (
        expected.lane === 'win32-x64' &&
        item.id === WINDOWS_DISTINCT_UPDATE_CASE &&
        value.observation?.kind === WINDOWS_DISTINCT_UPDATE_KIND
    )
        return inspectWindowsDistinctUpdate(value.observation, item, expected);
    assert.equal(value.observation, null, 'Unsupported installer observation contract.');
    return 'unsupported-native-case';
}
async function readInstallerCase(ref, readBytes) {
    const bytes = await readBytes(ref.path, INSTALLER_CASE_LIMIT);
    assert.ok(
        Buffer.isBuffer(bytes) &&
            bytes.length === ref.bytes &&
            bytes.length <= INSTALLER_CASE_LIMIT &&
            hash(bytes) === ref.sha256,
        'Installer lifecycle evidence changed after verification.',
    );
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    const value = JSON.parse(text);
    assert.equal(
        JSON.stringify(value) + '\n',
        text,
        'Require canonical complete installer case JSON.',
    );
    return value;
}

/** Reads all case projections before returning a blocked verdict. This can validate real
 * records when supplied, but currently no admitted qualifying installer producer exists. */
export async function consumeInstallerLifecycleEvidence(rawReceipt, rawExpected, readBytes) {
    const receipt = structuredClone(rawReceipt),
        expected = structuredClone(rawExpected);
    assert.equal(receipt.schemaVersion, 2);
    assert.equal(receipt.kind, 'native-installer-lifecycle');
    validateInstallerRun(receipt, expected);
    validateInstallerReferences(receipt, expected);
    const observations = [];
    const linuxFolderLineages = new Map();
    for (const item of receipt.cases) {
        const value = await readInstallerCase(item.lifecycleEvidence, readBytes);
        let status = inspectInstallerCaseObservation(value, item, expected);
        if (value.observation?.kind === 'macos-owned-offline-launch/v2') {
            await readMacOfflineRecords(value.observation, readBytes);
            if (item.evidence.some(({ path }) => path === MAC_OFFLINE_PROCESS_OBSERVATION))
                await readMacOfflineProcessObservation(value, item, expected, readBytes);
        }
        if (value.observation?.kind === interruptedRepairKind)
            await readMacInterruptedRepair(value.observation, item, expected, readBytes);
        if (value.observation?.kind === 'windows-native-readonly-consistency/v1')
            await readWindowsNativeRecords(value.observation, readBytes);
        if (value.observation?.kind === 'windows-native-owned-runtime/v1')
            await readWindowsNativeOwnedRecords(value.observation, readBytes);
        if (value.observation?.kind === 'windows-native-owned-runtime/v2')
            await readWindowsNativeOwnedSiblingRecords(value.observation, readBytes);
        if (value.observation?.kind === WINDOWS_DISTINCT_UPDATE_KIND)
            status = await readWindowsDistinctUpdateEvidence(
                value.observation,
                item,
                expected,
                readBytes,
            );
        if (item.id === 'linux-folder:update-distinct-version' && value.observation !== null)
            await readLinuxFolderUpdateEvidence(value.observation, item, expected, readBytes);
        if (
            expected.lane === 'linux-x64' &&
            Object.hasOwn(LINUX_FOLDER_CASES, item.id) &&
            value.observation?.kind === LINUX_FOLDER_CASES[item.id]
        )
            linuxFolderLineages.set(item.id, { item, lineage: value.observation.lineage });
        observations.push({ caseId: item.id, status });
    }
    for (const effect of [
        'offline-launch',
        'busy-refusal',
        'repair',
        'interrupted-recovery',
        'profile-report-preservation',
        'owned-integrations',
        'remove',
    ]) {
        const witness = linuxFolderLineages.get('linux-folder:' + effect);
        if (!witness) continue;
        const install = linuxFolderLineages.get('linux-folder:install');
        assert.ok(install, 'Missing Linux install lineage.');
        let lineage = install.lineage;
        if (effect === 'repair' || effect === 'interrupted-recovery') {
            // These cases may start from independent installations of the same archive.
            const extra = witness.item.evidence.find(
                ({ path }) => path === 'cases/linux-folder/' + effect + '/prior-install.json',
            );
            if (extra) {
                keys(extra, ['path', 'bytes', 'sha256']);
                const prior = await readInstallerCase(extra, readBytes);
                assert.equal(prior.observation?.kind, LINUX_FOLDER_CASES['linux-folder:install']);
                inspectInstallerCaseObservation(prior, install.item, expected);
                lineage = prior.observation.lineage;
                for (const role of [
                    'manifest',
                    'envelopeDescriptor',
                    'normalizedEnvelopeManifest',
                    'inventory',
                ])
                    assert.deepEqual(
                        lineage[role],
                        install.lineage[role],
                        'Linux fixture payload inventory changed.',
                    );
                assert.notDeepEqual(
                    lineage.owner,
                    install.lineage.owner,
                    'Linux fixture reused the primary install owner.',
                );
            }
        }
        assert.deepEqual(
            witness.lineage,
            lineage,
            'Linux ' + effect + ' case does not match same-run install lineage.',
        );
    }
    return { status: 'installer-lifecycle-unqualified', releaseAcceptance: false, observations };
}
