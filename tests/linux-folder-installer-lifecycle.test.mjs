import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { consumeInstallerLifecycleEvidence } from '../scripts/lib/installer-lifecycle-evidence.mjs';
import { installerMemoryFixture } from './fixtures/installer-lifecycle-memory.mjs';

const ids = ['linux-folder:install', 'linux-folder:remove', 'linux-folder:busy-refusal'];
const digest = (value) => ({ bytes: 10, sha256: value.repeat(64) });
function fixture() {
    const f = installerMemoryFixture('linux-x64');
    const inventory = { files: 5, bytes: 40, sha256: '1'.repeat(64) };
    const lineage = {
        manifest: digest('2'),
        envelopeDescriptor: digest('3'),
        normalizedEnvelopeManifest: digest('2'),
        record: digest('4'),
        owner: digest('5'),
        journal: digest('6'),
        menu: digest('7'),
        inventory,
    };
    for (const id of ids) {
        const install = id.endsWith(':install');
        const busy = id.endsWith(':busy-refusal');
        const proc = { pid: 31, uid: 1000, startTicks: '443', ownedExecutable: true };
        f.change(id, (row) => {
            row.observation = {
                kind: 'linux-native-folder-' + id.split(':')[1] + '/v1',
                archiveInput: structuredClone(row.package),
                lineage: structuredClone(lineage),
                effect: install
                    ? {
                          exitCode: 0,
                          signal: null,
                          explicitConfirmation: true,
                          initialTargetAbsent: true,
                          phase: 'candidate-active',
                          declaredMenu: digest('7'),
                          installedInventory: { ...inventory },
                      }
                    : busy
                      ? {
                            exitCode: 0,
                            signal: null,
                            installerExitCode: 78,
                            confirmationSubmitted: false,
                            applicationProcessBefore: { ...proc },
                            applicationProcessAfter: { ...proc },
                            applicationClose: { exitCode: 0, signal: null },
                            postCloseInventoryClear: true,
                            installedInventoryAfter: { ...inventory },
                            protectedAfter: {
                                manifest: digest('2'),
                                record: digest('4'),
                                owner: digest('5'),
                                journal: digest('6'),
                                menu: digest('7'),
                            },
                            profileSentinelBefore: digest('8'),
                            profileSentinelAfter: digest('8'),
                            unrelatedBefore: digest('9'),
                            unrelatedAfter: digest('9'),
                        }
                      : {
                            exitCode: 0,
                            signal: null,
                            explicitConfirmation: true,
                            payloadAbsent: true,
                            shortcutAbsent: true,
                            retainedMenuAbsent: true,
                            archivedJournal: digest('6'),
                            unrelatedBefore: digest('8'),
                            unrelatedAfter: digest('8'),
                            profileSentinelBefore: digest('9'),
                            profileSentinelAfter: digest('9'),
                        },
            };
        });
    }
    return f;
}
const read = ({ receipt, expected, read }) =>
    consumeInstallerLifecycleEvidence(receipt, expected, read);
test('native Linux folder install/removal are source-bound but unqualified', async () => {
    const r = await read(fixture());
    assert.equal(r.releaseAcceptance, false);
    assert.deepEqual(
        r.observations.filter((x) => ids.includes(x.caseId)).map((x) => x.status),
        [
            'archive-envelope-and-complete-installed-inventory-consistent-unqualified',
            'busy-refusal-and-owned-state-consistent-unqualified',
            'owned-removal-and-profile-sentinel-consistent-unqualified',
        ],
    );
});
test('Linux folder install refuses tar, descriptor, inventory, menu, scope and false-success substitutions', async () => {
    for (const change of [
        (v) => v.observation.archiveInput.bytes++,
        (v) => (v.observation.lineage.normalizedEnvelopeManifest.sha256 = '0'.repeat(64)),
        (v) => v.observation.effect.installedInventory.files--,
        (v) => (v.observation.effect.declaredMenu.sha256 = '0'.repeat(64)),
        (v) => (v.observation.effect.phase = 'candidate-confirmed'),
        (v) => (v.observation.effect.signal = 'SIGTERM'),
        (v) => (v.sourceTree = 'c'.repeat(40)),
        (v) => (v.runId = '999'),
    ]) {
        const f = fixture();
        f.change(ids[0], change);
        await assert.rejects(read(f));
    }
});
test('Linux folder remove refuses wrong owner lineage, remaining payload/menu, altered archive or sentinel', async () => {
    for (const change of [
        (v) => (v.observation.lineage.owner.sha256 = '0'.repeat(64)),
        (v) => (v.observation.effect.payloadAbsent = false),
        (v) => (v.observation.effect.shortcutAbsent = false),
        (v) => (v.observation.effect.retainedMenuAbsent = false),
        (v) => (v.observation.effect.archivedJournal.sha256 = '0'.repeat(64)),
        (v) => (v.observation.effect.profileSentinelAfter.sha256 = '0'.repeat(64)),
        (v) => (v.observation.effect.unrelatedAfter.sha256 = '0'.repeat(64)),
    ]) {
        const f = fixture();
        f.change(ids[1], change);
        await assert.rejects(read(f));
    }
    const f = fixture();
    f.change(ids[0], (v) => {
        v.observation = null;
    });
    await assert.rejects(read(f), /Missing Linux install lineage/);
});

test('busy witness requires real refusal semantics and exact intact lineage', async () => {
    for (const change of [
        (v) => {
            v.observation.effect.installerExitCode = 0;
        },
        (v) => {
            v.observation.effect.confirmationSubmitted = true;
        },
        (v) => {
            v.observation.effect.applicationProcessAfter.startTicks = '444';
        },
        (v) => {
            v.observation.effect.applicationProcessBefore.ownedExecutable = false;
        },
        (v) => {
            v.observation.effect.applicationClose.signal = 'SIGTERM';
        },
        (v) => {
            v.observation.effect.postCloseInventoryClear = false;
        },
        (v) => {
            v.observation.effect.installedInventoryAfter.files--;
        },
        (v) => {
            v.observation.effect.protectedAfter.menu.sha256 = '0'.repeat(64);
        },
        (v) => {
            v.observation.effect.protectedAfter.record.sha256 = '0'.repeat(64);
        },
        (v) => {
            v.observation.effect.profileSentinelAfter.sha256 = '0'.repeat(64);
        },
        (v) => {
            v.observation.effect.unrelatedAfter.sha256 = '0'.repeat(64);
        },
        (v) => {
            v.observation.lineage.owner.sha256 = '0'.repeat(64);
            v.observation.effect.protectedAfter.owner.sha256 = '0'.repeat(64);
        },
        (v) => {
            v.runAttempt = '3';
        },
    ]) {
        const f = fixture();
        f.change(ids[2], change);
        await assert.rejects(read(f));
    }
    const f = fixture();
    f.change(ids[1], (v) => {
        v.observation = null;
    });
    f.change(ids[0], (v) => {
        v.observation = null;
    });
    await assert.rejects(read(f), /Missing Linux install lineage/);
});

test('offline launch requires sandboxed installed runtime and observed normal retirement', async () => {
    const caseId = 'linux-folder:offline-launch';
    const offlineFixture = () => {
        const f = fixture();
        const install = f.receipt.cases.find((item) => item.id === 'linux-folder:install');
        const { lineage } = JSON.parse(f.files.get(install.lifecycleEvidence.path)).observation;
        f.change(caseId, (row) => {
            row.observation = {
                kind: 'linux-native-folder-offline-launch/v1',
                archiveInput: row.package,
                lineage,
                effect: {
                    exitCode: 0,
                    signal: null,
                    networkInterfaces: ['lo'],
                    packaged: true,
                    version: f.expected.version,
                    windowVisible: true,
                    disconnected: true,
                    process: { pid: 31, uid: 1000, startTicks: '443', ownedExecutable: true },
                    rendererSandbox: { pid: 32, noNewPrivs: 1, seccomp: 2 },
                    payload: {
                        installedExecutable: digest('a'),
                        envelopeExecutable: digest('a'),
                        installedAsar: digest('b'),
                        envelopeAsar: digest('b'),
                    },
                    postCloseInventoryClear: true,
                },
            };
        });
        return f;
    };
    const result = await read(offlineFixture());
    assert.equal(result.releaseAcceptance, false);
    assert.equal(
        result.observations.find((item) => item.caseId === caseId).status,
        'offline-sandboxed-folder-launch-and-closure-consistent-unqualified',
    );
    for (const change of [
        (row) => row.effect.networkInterfaces.push('eth0'),
        (row) => (row.effect.rendererSandbox.seccomp = 0),
        (row) => (row.effect.rendererSandbox.pid = row.effect.process.pid),
        (row) => (row.effect.payload.installedAsar.sha256 = 'c'.repeat(64)),
        (row) => (row.effect.postCloseInventoryClear = false),
        (row) => (row.effect.signal = 'SIGKILL'),
        (row) => (row.lineage.owner = digest('c')),
    ]) {
        const f = offlineFixture();
        f.change(caseId, (row) => change(row.observation));
        await assert.rejects(read(f));
    }
});

test('Linux final removal records retained profile/report bytes and only the owned shortcut', async () => {
    const preservation = 'linux-folder:profile-report-preservation';
    const integrations = 'linux-folder:owned-integrations';
    const menuName = 'diagnostic-hub-12345678-1234-1234-1234-123456789abc.desktop';
    const make = () => {
        const f = fixture();
        const install = f.receipt.cases.find((item) => item.id === 'linux-folder:install');
        const { lineage } = JSON.parse(f.files.get(install.lifecycleEvidence.path)).observation;
        const files = { knownHosts: digest('a'), updateReport: digest('b') };
        const externalMenu = digest('c');
        for (const [caseId, kind, effect] of [
            [
                preservation,
                'linux-native-folder-profile-report-preservation/v1',
                {
                    operation: 'remove',
                    filesBefore: files,
                    filesAfter: structuredClone(files),
                },
            ],
            [
                integrations,
                'linux-native-folder-owned-integrations/v1',
                {
                    beforeNames: ['unrelated.desktop'],
                    installedNames: [menuName, 'unrelated.desktop'],
                    afterNames: ['unrelated.desktop'],
                    ownedMenuName: menuName,
                    installedMenu: lineage.menu,
                    unrelatedMenuBefore: externalMenu,
                    unrelatedMenuAfter: { ...externalMenu },
                },
            ],
        ])
            f.change(caseId, (row) => {
                row.observation = {
                    kind,
                    archiveInput: row.package,
                    lineage,
                    effect: { exitCode: 0, signal: null, ...effect },
                };
            });
        return f;
    };
    const result = await read(make());
    assert.equal(result.releaseAcceptance, false);
    for (const id of [preservation, integrations])
        assert.match(
            result.observations.find((item) => item.caseId === id).status,
            /-unqualified$/,
        );
    for (const [id, change] of [
        [preservation, (effect) => (effect.filesAfter.updateReport = digest('d'))],
        [preservation, (effect) => (effect.operation = 'repair')],
        [integrations, (effect) => effect.afterNames.push(menuName)],
        [integrations, (effect) => (effect.unrelatedMenuAfter = digest('d'))],
    ]) {
        const f = make();
        f.change(id, (row) => change(row.observation.effect));
        await assert.rejects(read(f));
    }
});

test('interrupted Linux removal requires progress on the original uninstall journal', async () => {
    const caseId = 'linux-folder:interrupted-recovery';
    const make = () => {
        const f = fixture();
        const install = f.receipt.cases.find((item) => item.id === 'linux-folder:install');
        const { lineage } = JSON.parse(f.files.get(install.lifecycleEvidence.path)).observation;
        const snapshotSHA256 = 'e'.repeat(64);
        f.change(caseId, (row) => {
            row.observation = {
                kind: 'linux-native-folder-uninstall-recovery/v1',
                archiveInput: row.package,
                lineage,
                effect: {
                    exitCode: 0,
                    signal: null,
                    operation: 'uninstall-current',
                    interruptedBy: 'SIGKILL',
                    paused: { phase: 'deleting', index: 1, snapshotSHA256 },
                    completed: { phase: 'complete', index: 20, snapshotSHA256 },
                    payloadAbsent: true,
                    shortcutAbsent: true,
                    archivedJournal: lineage.journal,
                    profileSentinelBefore: digest('a'),
                    profileSentinelAfter: digest('a'),
                    unrelatedBefore: digest('b'),
                    unrelatedAfter: digest('b'),
                },
            };
        });
        return f;
    };
    const result = await read(make());
    assert.equal(result.releaseAcceptance, false);
    assert.equal(
        result.observations.find((item) => item.caseId === caseId).status,
        'explicit-native-uninstall-resumed-from-an-interrupted-journal-unqualified',
    );
    for (const change of [
        (effect) => (effect.completed.index = effect.paused.index),
        (effect) => (effect.completed.snapshotSHA256 = '0'.repeat(64)),
        (effect) => (effect.paused.phase = 'complete'),
        (effect) => (effect.interruptedBy = 'SIGTERM'),
        (effect) => (effect.archivedJournal = digest('c')),
        (effect) => (effect.shortcutAbsent = false),
    ]) {
        const f = make();
        f.change(caseId, (row) => change(row.observation.effect));
        await assert.rejects(read(f));
    }
});

function repairFixture() {
    const f = fixture();
    const install = f.receipt.cases.find((item) => item.id === 'linux-folder:install');
    const lineage = JSON.parse(f.files.get(install.lifecycleEvidence.path).toString()).observation
        .lineage;
    f.change('linux-folder:repair', (v) => {
        v.observation = {
            kind: 'linux-native-folder-pristine-repair/v1',
            archiveInput: v.package,
            lineage,
            effect: {
                exitCode: 0,
                signal: null,
                explicitConfirmation: true,
                scope: 'pristine-same-version-replacement',
                installedVersion: f.expected.version,
                replacementVersion: f.expected.version,
                beforeRoot: { device: '1', inode: '10' },
                retainedRoot: { device: '1', inode: '10' },
                repairedRoot: { device: '1', inode: '11' },
                repairedInventory: { ...lineage.inventory },
                retainedInventory: { ...lineage.inventory },
                activeManifest: { ...lineage.manifest },
                activeRecord: { ...lineage.record },
                activeMenu: { ...lineage.menu },
                activeOwner: digest('8'),
                activeJournal: digest('9'),
                archivedJournal: { ...lineage.journal },
                priorManifestSHA256: lineage.normalizedEnvelopeManifest.sha256,
                actualManifestSHA256: lineage.normalizedEnvelopeManifest.sha256,
                journalPhase: 'candidate-active',
                unrelatedBefore: digest('a'),
                unrelatedAfter: digest('a'),
                profileSentinelBefore: digest('b'),
                profileSentinelAfter: digest('b'),
            },
        };
    });
    return f;
}
test('native pristine same-version repair is a separate unqualified witness', async () => {
    const result = await read(repairFixture());
    assert.equal(
        result.observations.find((v) => v.caseId === 'linux-folder:repair').status,
        'pristine-native-replacement-and-retained-predecessor-unqualified',
    );
    assert.equal(result.releaseAcceptance, false);
    for (const change of [
        (v) => {
            v.observation.effect.scope = 'damaged-payload-repair';
        },
        (v) => {
            v.observation.effect.replacementVersion = '0.6.1';
        },
        (v) => {
            v.observation.effect.repairedRoot = v.observation.effect.beforeRoot;
        },
        (v) => {
            v.observation.effect.retainedRoot.inode = '12';
        },
        (v) => {
            v.observation.effect.activeOwner = v.observation.lineage.owner;
        },
        (v) => {
            v.observation.effect.repairedInventory.files--;
        },
        (v) => {
            v.observation.effect.retainedInventory.sha256 = 'c'.repeat(64);
        },
        (v) => {
            v.observation.effect.archivedJournal.sha256 = 'c'.repeat(64);
        },
        (v) => {
            v.observation.effect.activeMenu.sha256 = 'c'.repeat(64);
        },
        (v) => {
            v.observation.effect.profileSentinelAfter.sha256 = 'c'.repeat(64);
        },
        (v) => {
            v.observation.effect.journalPhase = 'candidate-confirmed';
        },
        (v) => {
            v.observation.effect.explicitConfirmation = false;
        },
    ]) {
        const altered = repairFixture();
        altered.change('linux-folder:repair', change);
        await assert.rejects(read(altered));
    }
});

test('replays an isolated repair install against the same shipping folder payload', async () => {
    const repairId = 'linux-folder:repair';
    function isolatedFixture(changePrior = () => {}) {
        const f = repairFixture();
        const prior = structuredClone(f.values.get('linux-folder:install'));
        prior.observation.lineage.owner = digest('c');
        f.change(repairId, (row) => {
            row.observation.lineage = structuredClone(prior.observation.lineage);
        });
        changePrior(prior);
        const bytes = Buffer.from(JSON.stringify(prior) + '\n');
        const path = 'cases/linux-folder/repair/prior-install.json';
        const item = f.receipt.cases.find(({ id }) => id === repairId);
        f.files.set(path, bytes);
        item.evidence.push({
            path,
            bytes: bytes.length,
            sha256: createHash('sha256').update(bytes).digest('hex'),
        });
        return { f, item };
    }
    const { f, item } = isolatedFixture();
    const replay = await read(f);
    assert.equal(replay.releaseAcceptance, false);
    item.evidence.pop();
    await assert.rejects(read(f), /does not match same-run install lineage/);
    for (const change of [
        (prior) => (prior.runId = '124'),
        (prior) => (prior.sourceCommit = 'b'.repeat(40)),
        (prior) => (prior.package.sha256 = 'c'.repeat(64)),
        (prior) => (prior.observation.effect.explicitConfirmation = false),
        (prior) => (prior.observation.lineage.owner = digest('d')),
        (prior) => {
            prior.observation.lineage.inventory.sha256 = 'd'.repeat(64);
            prior.observation.effect.installedInventory.sha256 = 'd'.repeat(64);
        },
    ])
        await assert.rejects(read(isolatedFixture(change).f));
});
