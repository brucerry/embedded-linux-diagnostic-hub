import assert from 'node:assert/strict';
import test from 'node:test';
import { consumeInstallerLifecycleEvidence } from '../scripts/lib/installer-lifecycle-evidence.mjs';
import { installerMemoryFixture } from './fixtures/installer-lifecycle-memory.mjs';

const ids = ['linux-folder:install', 'linux-folder:remove'];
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
        f.change(id, (row) => {
            row.observation = {
                kind: 'linux-native-folder-' + (install ? 'install' : 'remove') + '/v1',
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
