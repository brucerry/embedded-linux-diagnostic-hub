import assert from 'node:assert/strict';
import { inspectLinuxFolderUpdate } from './linux-folder-update-evidence.mjs';
export const LINUX_FOLDER_CASES = Object.freeze({
    'linux-folder:install': 'linux-native-folder-install/v1',
    'linux-folder:offline-launch': 'linux-native-folder-offline-launch/v1',
    'linux-folder:busy-refusal': 'linux-native-folder-busy-refusal/v1',
    'linux-folder:repair': 'linux-native-folder-pristine-repair/v1',
    'linux-folder:update-distinct-version': 'linux-native-folder-distinct-update/v1',
    'linux-folder:interrupted-recovery': 'linux-native-folder-uninstall-recovery/v1',
    'linux-folder:profile-report-preservation':
        'linux-native-folder-profile-report-preservation/v1',
    'linux-folder:owned-integrations': 'linux-native-folder-owned-integrations/v1',
    'linux-folder:remove': 'linux-native-folder-remove/v1',
});
const SHA = /^[a-f0-9]{64}$/;
const PKG = 'Diagnostic-Hub-linux-x64.tar.gz';
const limit = 2 * 1024 ** 3;
function keys(value, list) {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value));
    assert.deepEqual(Object.keys(value).sort(), [...list].sort());
}
function digest(value, maximum) {
    keys(value, ['bytes', 'sha256']);
    assert.ok(Number.isSafeInteger(value.bytes) && value.bytes > 0 && value.bytes <= maximum);
    assert.match(value.sha256, SHA);
}
function inventory(value) {
    keys(value, ['files', 'bytes', 'sha256']);
    digest({ bytes: value.bytes, sha256: value.sha256 }, limit);
    assert.ok(Number.isSafeInteger(value.files) && value.files >= 2 && value.files <= 20000);
}
function installedProcess(process) {
    keys(process, ['pid', 'uid', 'startTicks', 'ownedExecutable']);
    assert.ok(Number.isSafeInteger(process.pid) && process.pid > 0);
    assert.ok(Number.isSafeInteger(process.uid) && process.uid > 0);
    assert.match(process.startTicks, /^[1-9][0-9]{0,19}$/);
    assert.equal(process.ownedExecutable, true);
}
function inspectOfflineLaunch(effect, version) {
    keys(effect, [
        'exitCode',
        'signal',
        'networkInterfaces',
        'packaged',
        'version',
        'windowVisible',
        'disconnected',
        'process',
        'rendererSandbox',
        'payload',
        'postCloseInventoryClear',
    ]);
    assert.equal(effect.exitCode, 0);
    assert.equal(effect.signal, null);
    assert.deepEqual(effect.networkInterfaces, ['lo']);
    assert.equal(effect.packaged, true);
    assert.equal(effect.version, version);
    assert.equal(effect.windowVisible, true);
    assert.equal(effect.disconnected, true);
    installedProcess(effect.process);
    keys(effect.rendererSandbox, ['pid', 'noNewPrivs', 'seccomp']);
    assert.ok(
        Number.isSafeInteger(effect.rendererSandbox.pid) &&
            effect.rendererSandbox.pid > 0 &&
            effect.rendererSandbox.pid !== effect.process.pid,
    );
    assert.equal(effect.rendererSandbox.noNewPrivs, 1);
    assert.equal(effect.rendererSandbox.seccomp, 2);
    keys(effect.payload, [
        'installedExecutable',
        'envelopeExecutable',
        'installedAsar',
        'envelopeAsar',
    ]);
    for (const role of ['Executable', 'Asar']) {
        digest(effect.payload['installed' + role], limit);
        assert.deepEqual(effect.payload['installed' + role], effect.payload['envelope' + role]);
    }
    assert.equal(effect.postCloseInventoryClear, true);
}
/** Closed semantics for one real native-folder test projection. Does not authenticate
 * producer, finalize active journal, cover AppImage or qualify the final release. */
export function inspectLinuxFolderInstaller(observation, item, expected) {
    assert.equal(expected.lane, 'linux-x64');
    assert.ok(Object.hasOwn(LINUX_FOLDER_CASES, item.id));
    assert.equal(observation.kind, LINUX_FOLDER_CASES[item.id]);
    const installing = item.id === 'linux-folder:install';
    keys(observation, ['kind', 'archiveInput', 'lineage', 'effect']);
    const archives = expected.artifacts.filter((record) => record.name === PKG);
    assert.equal(archives.length, 1, 'Require independently selected Linux archive.');
    keys(observation.archiveInput, ['name', 'bytes', 'sha256']);
    assert.deepEqual(observation.archiveInput, archives[0]);
    digest({ bytes: archives[0].bytes, sha256: archives[0].sha256 }, limit);
    const { lineage, effect } = observation;
    keys(lineage, [
        'manifest',
        'envelopeDescriptor',
        'normalizedEnvelopeManifest',
        'record',
        'owner',
        'journal',
        'menu',
        'inventory',
    ]);
    for (const [key, size] of [
        ['manifest', 4 * 1024 ** 2],
        ['envelopeDescriptor', 4 * 1024 ** 2],
        ['normalizedEnvelopeManifest', 4 * 1024 ** 2],
        ['record', 16384],
        ['owner', 16384],
        ['journal', 8192],
        ['menu', 8192],
    ])
        digest(lineage[key], size);
    assert.deepEqual(lineage.manifest, lineage.normalizedEnvelopeManifest);
    inventory(lineage.inventory);
    assert.equal(effect.exitCode, 0);
    assert.equal(effect.signal, null);
    if (item.id === 'linux-folder:update-distinct-version') {
        const result = inspectLinuxFolderUpdate(observation, expected);
        if (!Object.hasOwn(effect, 'launch')) return result;
        inspectOfflineLaunch(effect.launch, expected.version);
        return 'distinct-folder-update-and-sandboxed-launch-consistent-unqualified';
    }
    if (installing) {
        keys(effect, [
            'exitCode',
            'signal',
            'explicitConfirmation',
            'initialTargetAbsent',
            'phase',
            'declaredMenu',
            'installedInventory',
        ]);
        assert.equal(effect.explicitConfirmation, true);
        assert.equal(effect.initialTargetAbsent, true);
        assert.equal(effect.phase, 'candidate-active');
        assert.deepEqual(effect.declaredMenu, lineage.menu);
        inventory(effect.installedInventory);
        assert.deepEqual(effect.installedInventory, lineage.inventory);
        return 'archive-envelope-and-complete-installed-inventory-consistent-unqualified';
    }
    if (item.id === 'linux-folder:offline-launch') {
        inspectOfflineLaunch(effect, expected.version);
        return 'offline-sandboxed-folder-launch-and-closure-consistent-unqualified';
    }
    if (item.id === 'linux-folder:busy-refusal') {
        keys(effect, [
            'exitCode',
            'signal',
            'installerExitCode',
            'confirmationSubmitted',
            'applicationProcessBefore',
            'applicationProcessAfter',
            'applicationClose',
            'postCloseInventoryClear',
            'installedInventoryAfter',
            'protectedAfter',
            'profileSentinelBefore',
            'profileSentinelAfter',
            'unrelatedBefore',
            'unrelatedAfter',
        ]);
        assert.equal(effect.installerExitCode, 78);
        assert.equal(effect.confirmationSubmitted, false);
        installedProcess(effect.applicationProcessBefore);
        installedProcess(effect.applicationProcessAfter);
        assert.deepEqual(effect.applicationProcessAfter, effect.applicationProcessBefore);
        keys(effect.applicationClose, ['exitCode', 'signal']);
        assert.equal(effect.applicationClose.exitCode, 0);
        assert.equal(effect.applicationClose.signal, null);
        assert.equal(effect.postCloseInventoryClear, true);
        inventory(effect.installedInventoryAfter);
        assert.deepEqual(effect.installedInventoryAfter, lineage.inventory);
        keys(effect.protectedAfter, ['manifest', 'record', 'owner', 'journal', 'menu']);
        for (const key of Object.keys(effect.protectedAfter))
            assert.deepEqual(
                effect.protectedAfter[key],
                lineage[key],
                'Protected install lineage changed during busy refusal.',
            );
        for (const label of ['profileSentinel', 'unrelated']) {
            digest(effect[label + 'Before'], 8192);
            digest(effect[label + 'After'], 8192);
            assert.deepEqual(effect[label + 'After'], effect[label + 'Before']);
        }
        return 'busy-refusal-and-owned-state-consistent-unqualified';
    }
    if (item.id === 'linux-folder:repair') {
        keys(effect, [
            'exitCode',
            'signal',
            'explicitConfirmation',
            'scope',
            'installedVersion',
            'replacementVersion',
            'beforeRoot',
            'retainedRoot',
            'repairedRoot',
            'repairedInventory',
            'retainedInventory',
            'activeManifest',
            'activeRecord',
            'activeOwner',
            'activeJournal',
            'activeMenu',
            'archivedJournal',
            'priorManifestSHA256',
            'actualManifestSHA256',
            'journalPhase',
            'unrelatedBefore',
            'unrelatedAfter',
            'profileSentinelBefore',
            'profileSentinelAfter',
        ]);
        assert.equal(effect.scope, 'pristine-same-version-replacement');
        assert.equal(effect.explicitConfirmation, true);
        assert.equal(effect.installedVersion, expected.version);
        assert.equal(effect.replacementVersion, expected.version);
        for (const root of [effect.beforeRoot, effect.retainedRoot, effect.repairedRoot]) {
            keys(root, ['device', 'inode']);
            assert.match(root.device, /^(0|[1-9][0-9]{0,19})$/);
            assert.match(root.inode, /^[1-9][0-9]{0,19}$/);
        }
        assert.deepEqual(effect.retainedRoot, effect.beforeRoot);
        assert.notDeepEqual(effect.repairedRoot, effect.beforeRoot);
        for (const current of [effect.repairedInventory, effect.retainedInventory]) {
            inventory(current);
            assert.deepEqual(current, lineage.inventory);
        }
        assert.deepEqual(effect.activeManifest, lineage.manifest);
        assert.deepEqual(effect.activeRecord, lineage.record);
        assert.deepEqual(effect.activeMenu, lineage.menu);
        assert.deepEqual(effect.archivedJournal, lineage.journal);
        digest(effect.activeOwner, 16384);
        digest(effect.activeJournal, 8192);
        assert.notEqual(effect.activeOwner.sha256, lineage.owner.sha256);
        assert.notEqual(effect.activeJournal.sha256, lineage.journal.sha256);
        assert.equal(effect.priorManifestSHA256, lineage.normalizedEnvelopeManifest.sha256);
        assert.equal(effect.actualManifestSHA256, lineage.normalizedEnvelopeManifest.sha256);
        assert.equal(effect.journalPhase, 'candidate-active');
        for (const label of ['profileSentinel', 'unrelated']) {
            digest(effect[label + 'Before'], 8192);
            digest(effect[label + 'After'], 8192);
            assert.deepEqual(effect[label + 'Before'], effect[label + 'After']);
        }
        return 'pristine-native-replacement-and-retained-predecessor-unqualified';
    }
    if (item.id === 'linux-folder:interrupted-recovery') {
        keys(effect, [
            'exitCode',
            'signal',
            'operation',
            'interruptedBy',
            'paused',
            'completed',
            'payloadAbsent',
            'shortcutAbsent',
            'archivedJournal',
            'profileSentinelBefore',
            'profileSentinelAfter',
            'unrelatedBefore',
            'unrelatedAfter',
        ]);
        assert.equal(effect.operation, 'uninstall-current');
        assert.equal(effect.interruptedBy, 'SIGKILL');
        const { paused, completed } = effect;
        for (const value of [paused, completed]) {
            keys(value, ['phase', 'index', 'snapshotSHA256']);
            assert.ok(
                Number.isSafeInteger(value.index) && value.index >= 0 && value.index <= 20000,
            );
            assert.match(value.snapshotSHA256, SHA);
        }
        assert.equal(paused.phase, 'deleting');
        assert.equal(completed.phase, 'complete');
        assert.ok(completed.index > paused.index);
        assert.equal(completed.snapshotSHA256, paused.snapshotSHA256);
        assert.equal(effect.payloadAbsent, true);
        assert.equal(effect.shortcutAbsent, true);
        assert.deepEqual(effect.archivedJournal, lineage.journal);
        for (const name of ['profileSentinel', 'unrelated']) {
            digest(effect[name + 'Before'], 8192);
            assert.deepEqual(effect[name + 'After'], effect[name + 'Before']);
        }
        return 'explicit-native-uninstall-resumed-from-an-interrupted-journal-unqualified';
    }
    if (item.id === 'linux-folder:profile-report-preservation') {
        keys(effect, ['exitCode', 'signal', 'operation', 'filesBefore', 'filesAfter']);
        assert.equal(effect.operation, 'remove');
        for (const files of [effect.filesBefore, effect.filesAfter]) {
            keys(files, ['knownHosts', 'updateReport']);
            digest(files.knownHosts, 8192);
            digest(files.updateReport, 4 * 1024 ** 2);
        }
        assert.deepEqual(effect.filesAfter, effect.filesBefore);
        return 'profile-host-trust-and-saved-update-report-preserved-unqualified';
    }
    if (item.id === 'linux-folder:owned-integrations') {
        keys(effect, [
            'exitCode',
            'signal',
            'beforeNames',
            'installedNames',
            'afterNames',
            'ownedMenuName',
            'installedMenu',
            'unrelatedMenuBefore',
            'unrelatedMenuAfter',
        ]);
        assert.match(
            effect.ownedMenuName,
            /^diagnostic-hub-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.desktop$/,
        );
        const unrelated = ['unrelated.desktop'];
        assert.deepEqual(effect.beforeNames, unrelated);
        assert.deepEqual(effect.installedNames, [...unrelated, effect.ownedMenuName].sort());
        assert.deepEqual(effect.afterNames, unrelated);
        assert.deepEqual(effect.installedMenu, lineage.menu);
        digest(effect.unrelatedMenuBefore, 8192);
        assert.deepEqual(effect.unrelatedMenuAfter, effect.unrelatedMenuBefore);
        return 'owned-menu-created-and-removed-with-unrelated-menu-retained-unqualified';
    }
    keys(effect, [
        'exitCode',
        'signal',
        'explicitConfirmation',
        'payloadAbsent',
        'shortcutAbsent',
        'archivedJournal',
        'retainedMenuAbsent',
        'unrelatedBefore',
        'unrelatedAfter',
        'profileSentinelBefore',
        'profileSentinelAfter',
    ]);
    assert.equal(effect.explicitConfirmation, true);
    assert.equal(effect.payloadAbsent, true);
    assert.equal(effect.shortcutAbsent, true);
    assert.equal(effect.retainedMenuAbsent, true);
    for (const key of [
        'archivedJournal',
        'unrelatedBefore',
        'unrelatedAfter',
        'profileSentinelBefore',
        'profileSentinelAfter',
    ])
        digest(effect[key], 8192);
    assert.deepEqual(effect.archivedJournal, lineage.journal);
    assert.deepEqual(effect.unrelatedAfter, effect.unrelatedBefore);
    assert.deepEqual(effect.profileSentinelAfter, effect.profileSentinelBefore);
    return 'owned-removal-and-profile-sentinel-consistent-unqualified';
}
