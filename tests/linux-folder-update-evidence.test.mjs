import assert from 'node:assert/strict';
import test from 'node:test';
import { consumeInstallerLifecycleEvidence } from '../scripts/lib/installer-lifecycle-evidence.mjs';
import { linuxFolderUpdateEvidenceReference } from '../scripts/lib/linux-folder-update-evidence.mjs';
import { digest } from '../scripts/lib/staged-artifact-gate.mjs';
import { installerMemoryFixture } from './fixtures/installer-lifecycle-memory.mjs';

const caseId = 'linux-folder:update-distinct-version';
const product = 'dev.diagnostichub.desktop';
const installationId = '00000000-0000-4000-8000-000000000001';
const priorVersion = '0.5.99';
const root = '/synthetic/installed';
const menuData = { bytes: 16, sha256: digest('synthetic-menu') };
const profileData = { bytes: 3, sha256: digest('synthetic-profile') };
const sentinelData = { bytes: 3, sha256: digest('synthetic-unrelated') };

function side(version, sourceCommit, transaction, previousSHA256) {
    const manifest = {
        schemaVersion: 1,
        product,
        layout: 'linux-folder',
        platform: 'linux',
        arch: 'x64',
        version,
        sourceCommit,
        entryPoint: 'app/diagnostic-hub',
        files: [
            { kind: 'file', path: 'app/diagnostic-hub', bytes: 3, sha256: digest(version) },
            {
                kind: 'file',
                path: 'app/resources/app.asar',
                bytes: 7,
                sha256: digest('asar-' + version),
            },
        ],
    };
    const census = manifest.files.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 }));
    const manifestSHA256 = digest(JSON.stringify(manifest));
    const transactionId = '00000000-0000-4000-8000-00000000000' + transaction;
    const integration = {
        kind: 'linux-desktop',
        path: '/synthetic/menu/diagnostic-hub-' + installationId + '.desktop',
        root,
        installationId,
        uid: 1000,
        ...menuData,
    };
    return {
        manifest,
        summary: { files: 2, bytes: 10, sha256: digest(JSON.stringify(census)) },
        owner: {
            schemaVersion: 1,
            product,
            root,
            installationId,
            transactionId,
            options: { startMenu: true, desktop: false, launch: false },
            integrations: [integration],
        },
        record: { schemaVersion: 1, product, installationId, manifestSHA256, profile: 'dedicated' },
        journal: {
            schemaVersion: 1,
            root,
            uid: 1000,
            transactionId,
            installationId,
            profile: '/synthetic/profiles/' + installationId,
            candidateSHA256: manifestSHA256,
            previousSHA256,
            owner: { pid: transaction, startTicks: '4', executable: '/synthetic/setup' },
            phase: 'candidate-active',
            menu: {
                action: previousSHA256 ? 'unchanged' : 'create',
                before: previousSHA256 ? integration : null,
                after: integration,
                beforeFile: null,
                phase: 'applied',
            },
        },
    };
}

function fixture(changeActiveJournal = () => {}) {
    const f = installerMemoryFixture('linux-x64');
    const { sourceCommit, sourceTree, version } = f.expected;
    const prior = side(priorVersion, sourceCommit, 2, null);
    const active = side(version, sourceCommit, 3, prior.journal.candidateSHA256);
    changeActiveJournal(active.journal);
    const priorArchive = {
        name: 'Diagnostic-Hub-linux-x64.tar.gz',
        bytes: 120,
        sha256: digest(priorVersion),
    };
    const retained = {
        predecessorBuild: {
            kind: 'synthetic-managed-predecessor',
            sourceCommit,
            sourceTree,
            version: priorVersion,
            artifact: priorArchive,
            versionOnlyOverrides: { packageJSON: digest('package'), lockJSON: digest('lock') },
        },
        priorDescriptor: prior.manifest,
        priorManifest: prior.manifest,
        priorOwner: prior.owner,
        priorRecord: prior.record,
        priorJournal: prior.journal,
        activeDescriptor: active.manifest,
        activeManifest: active.manifest,
        activeOwner: active.owner,
        activeRecord: active.record,
        activeJournal: active.journal,
    };
    const references = {};
    for (const [role, value] of Object.entries(retained)) {
        const bytes = Buffer.from(
            JSON.stringify(value, null, role.endsWith('Descriptor') ? 2 : undefined),
        );
        const reference = linuxFolderUpdateEvidenceReference(role, bytes);
        f.files.set(reference.path, bytes);
        references[role] = reference;
    }
    const rawDigest = (role) => {
        const { bytes, sha256 } = references[role];
        return { bytes, sha256 };
    };
    const priorRoot = { device: '12', inode: '34' };
    f.change(caseId, (row) => {
        row.observation = {
            kind: 'linux-native-folder-distinct-update/v1',
            archiveInput: row.package,
            lineage: {
                manifest: rawDigest('priorManifest'),
                envelopeDescriptor: rawDigest('priorDescriptor'),
                normalizedEnvelopeManifest: rawDigest('priorManifest'),
                owner: rawDigest('priorOwner'),
                record: rawDigest('priorRecord'),
                journal: rawDigest('priorJournal'),
                menu: menuData,
                inventory: prior.summary,
            },
            effect: {
                exitCode: 0,
                signal: null,
                explicitConfirmation: true,
                priorVersion,
                priorArchive,
                priorRoot,
                retainedRoot: priorRoot,
                activeRoot: { ...priorRoot, inode: '35' },
                retainedInventory: prior.summary,
                activeInventory: active.summary,
                profileBefore: profileData,
                profileAfter: profileData,
                unrelatedBefore: sentinelData,
                unrelatedAfter: sentinelData,
                activeMenu: menuData,
                records: references,
            },
        };
    });
    const item = f.receipt.cases.find(({ id }) => id === caseId);
    item.evidence.push(...Object.values(references));
    return { ...f, item, references };
}

const read = ({ receipt, expected, read }) =>
    consumeInstallerLifecycleEvidence(receipt, expected, read);

test('replays distinct Linux update records without admitting synthetic provenance', async () => {
    const result = await read(fixture());
    assert.equal(result.releaseAcceptance, false);
    assert.equal(
        result.observations.find(({ caseId: id }) => id === caseId).status,
        'distinct-folder-update-projection-consistent-unqualified',
    );
});

test('binds the updated application launch to its retained successor manifest and shutdown', async () => {
    const f = fixture();
    const version = f.expected.version;
    const executable = { bytes: 3, sha256: digest(version) };
    const asar = { bytes: 7, sha256: digest('asar-' + version) };
    f.change(caseId, (row) => {
        row.observation.effect.launch = {
            networkInterfaces: ['lo'],
            version,
            packaged: true,
            windowVisible: true,
            disconnected: true,
            process: { pid: 7, uid: 1000, startTicks: '1234', ownedExecutable: true },
            rendererSandbox: { pid: 8, noNewPrivs: 1, seccomp: 2 },
            payload: {
                installedExecutable: executable,
                envelopeExecutable: executable,
                installedAsar: asar,
                envelopeAsar: asar,
            },
            exitCode: 0,
            signal: null,
            postCloseInventoryClear: true,
        };
    });
    f.item.evidence.push(...Object.values(f.references));
    const result = await read(f);
    assert.equal(
        result.observations.find(({ caseId: id }) => id === caseId).status,
        'distinct-folder-update-and-sandboxed-launch-consistent-unqualified',
    );
    f.change(caseId, (row) => {
        const foreign = { bytes: 7, sha256: digest('foreign asar') };
        row.observation.effect.launch.payload.installedAsar = foreign;
        row.observation.effect.launch.payload.envelopeAsar = foreign;
    });
    f.item.evidence.push(...Object.values(f.references));
    await assert.rejects(read(f));
});

test('a rehashed journal cannot substitute a different predecessor', async () => {
    await assert.rejects(
        read(
            fixture((journal) => {
                journal.previousSHA256 = digest('swapped predecessor');
            }),
        ),
    );
});

test('refuses missing and altered raw update evidence independently of case JSON', async () => {
    const missing = fixture();
    missing.item.evidence = missing.item.evidence.filter(
        (ref) => ref.path !== missing.references.activeRecord.path,
    );
    await assert.rejects(read(missing), /Missing unique retained Linux folder update evidence/);
    const altered = fixture();
    altered.files.set(altered.references.activeOwner.path, Buffer.from('{}'));
    await assert.rejects(read(altered));
});
