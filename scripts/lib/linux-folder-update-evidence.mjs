import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import path from 'node:path';
import semver from 'semver';
import {
    validateInstallationManifest,
    validateInstallationRecord,
} from '../../shared/installation.ts';

const archiveName = 'Diagnostic-Hub-linux-x64.tar.gz';
const evidenceDirectory = 'cases/linux-folder/update-distinct-version/';
const sha256 = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const metaLimit = 16 * 1024;
const manifestLimit = 4 * 1024 ** 2;
const roles = Object.freeze({
    predecessorBuild: metaLimit,
    priorDescriptor: manifestLimit,
    priorManifest: manifestLimit,
    priorOwner: metaLimit,
    priorRecord: metaLimit,
    priorJournal: metaLimit,
    activeDescriptor: manifestLimit,
    activeManifest: manifestLimit,
    activeOwner: metaLimit,
    activeRecord: metaLimit,
    activeJournal: metaLimit,
});

function keys(value, names) {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value));
    assert.deepEqual(Object.keys(value).sort(), [...names].sort());
}

function hash(bytes) {
    return createHash('sha256').update(bytes).digest('hex');
}

function digest(value, maximum) {
    keys(value, ['bytes', 'sha256']);
    assert.ok(Number.isSafeInteger(value.bytes) && value.bytes > 0 && value.bytes <= maximum);
    assert.match(value.sha256, sha256);
}

function recordDigest({ bytes, sha256 }) {
    return { bytes, sha256 };
}

function assertRootIdentity(identity) {
    keys(identity, ['device', 'inode']);
    assert.match(identity.device, /^(0|[1-9][0-9]{0,19})$/);
    assert.match(identity.inode, /^[1-9][0-9]{0,19}$/);
}

export function linuxFolderUpdateEvidenceReference(role, bytes) {
    assert.ok(Object.hasOwn(roles, role));
    assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= roles[role]);
    return { path: evidenceDirectory + role + '.json', bytes: bytes.length, sha256: hash(bytes) };
}

/** Checks the update projection. Attached metadata is replayed separately. */
export function inspectLinuxFolderUpdate({ archiveInput, lineage, effect }, expected) {
    keys(effect, [
        'exitCode',
        'signal',
        'explicitConfirmation',
        'priorVersion',
        'priorArchive',
        'priorRoot',
        'retainedRoot',
        'activeRoot',
        'retainedInventory',
        'activeInventory',
        'profileBefore',
        'profileAfter',
        'unrelatedBefore',
        'unrelatedAfter',
        'activeMenu',
        'records',
        ...(Object.hasOwn(effect, 'launch') ? ['launch'] : []),
    ]);
    assert.equal(effect.explicitConfirmation, true);
    assert.equal(semver.valid(effect.priorVersion), effect.priorVersion);
    assert.ok(semver.lt(effect.priorVersion, expected.version));
    keys(effect.priorArchive, ['name', 'bytes', 'sha256']);
    assert.equal(effect.priorArchive.name, archiveName);
    digest(recordDigest(effect.priorArchive), 2 * 1024 ** 3);
    assert.notEqual(effect.priorArchive.sha256, archiveInput.sha256);
    for (const identity of [effect.priorRoot, effect.retainedRoot, effect.activeRoot])
        assertRootIdentity(identity);
    assert.deepEqual(effect.retainedRoot, effect.priorRoot);
    assert.notDeepEqual(effect.activeRoot, effect.priorRoot);
    assert.deepEqual(effect.retainedInventory, lineage.inventory);
    for (const field of ['profile', 'unrelated']) {
        digest(effect[field + 'Before'], metaLimit);
        assert.deepEqual(effect[field + 'After'], effect[field + 'Before']);
    }
    digest(effect.activeMenu, metaLimit);
    keys(effect.records, Object.keys(roles));
    for (const [role, maximum] of Object.entries(roles)) {
        const reference = effect.records[role];
        keys(reference, ['path', 'bytes', 'sha256']);
        assert.equal(reference.path, evidenceDirectory + role + '.json');
        digest(recordDigest(reference), maximum);
    }
    for (const [role, field] of [
        ['priorDescriptor', 'envelopeDescriptor'],
        ['priorManifest', 'manifest'],
        ['priorOwner', 'owner'],
        ['priorRecord', 'record'],
        ['priorJournal', 'journal'],
    ])
        assert.deepEqual(recordDigest(effect.records[role]), lineage[field]);
    return 'distinct-folder-update-projection-consistent-unqualified';
}

function inventory(manifest) {
    const rows = manifest.files.map(({ kind, path, bytes, sha256 }) => {
        assert.equal(kind, 'file');
        return { path, bytes, sha256 };
    });
    rows.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
    return {
        files: rows.length,
        bytes: rows.reduce((total, row) => total + row.bytes, 0),
        sha256: hash(JSON.stringify(rows)),
    };
}

function installedSide(raw, records, prefix, selectedVersion, sourceCommit, census, menu) {
    const manifestField = prefix + 'Manifest';
    const manifest = validateInstallationManifest(raw[manifestField]);
    assert.deepEqual(manifest, validateInstallationManifest(raw[prefix + 'Descriptor']));
    assert.equal(manifest.layout, 'linux-folder');
    assert.equal(manifest.sourceCommit, sourceCommit);
    assert.equal(manifest.version, selectedVersion);
    assert.equal(hash(JSON.stringify(manifest)), records[manifestField].sha256);
    assert.deepEqual(inventory(manifest), census);

    const record = validateInstallationRecord(raw[prefix + 'Record']);
    const owner = raw[prefix + 'Owner'];
    const journal = raw[prefix + 'Journal'];
    assert.equal(record.profile, 'dedicated');
    assert.equal(record.manifestSHA256, records[manifestField].sha256);
    assert.match(owner.installationId, uuid);
    assert.match(owner.transactionId, uuid);
    assert.equal(owner.installationId, record.installationId);
    assert.ok(typeof owner.root === 'string' && owner.root.startsWith('/'));
    assert.equal(path.posix.normalize(owner.root), owner.root);
    assert.ok(owner.options && typeof owner.options === 'object');
    assert.equal(owner.integrations.length, 1);
    const integration = owner.integrations[0];
    assert.equal(integration.installationId, owner.installationId);
    assert.equal(
        path.posix.basename(integration.path),
        'diagnostic-hub-' + owner.installationId + '.desktop',
    );
    assert.deepEqual(recordDigest(integration), menu);
    assert.equal(journal.phase, 'candidate-active');
    assert.equal(journal.root, owner.root);
    assert.equal(path.posix.basename(journal.profile), owner.installationId);
    assert.equal(journal.installationId, owner.installationId);
    assert.equal(journal.transactionId, owner.transactionId);
    assert.equal(journal.candidateSHA256, records[manifestField].sha256);
    assert.equal(journal.menu.phase, 'applied');
    assert.deepEqual(journal.menu.after, integration);
    return { owner, journal, integration, manifest };
}

/** Rehash and replay the raw metadata from one actual update. The synthetic predecessor
 * and the observer's process and filesystem claims remain subject to separate admission. */
export async function readLinuxFolderUpdateEvidence(observation, item, expected, readBytes) {
    const { lineage, effect } = observation;
    const { records } = effect;
    const raw = {};
    for (const [role, maximum] of Object.entries(roles)) {
        const ref = records[role];
        assert.equal(
            item.evidence.filter(
                (entry) =>
                    entry.path === ref.path &&
                    entry.bytes === ref.bytes &&
                    entry.sha256 === ref.sha256,
            ).length,
            1,
            'Missing unique retained Linux folder update evidence.',
        );
        const bytes = await readBytes(ref.path, maximum);
        assert.deepEqual(linuxFolderUpdateEvidenceReference(role, bytes), ref);
        const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
        const value = JSON.parse(text);
        const compact = JSON.stringify(value);
        const pretty = JSON.stringify(value, null, 2);
        assert.ok(
            [compact, compact + '\n', pretty, pretty + '\n'].includes(text),
            'Invalid retained Linux update JSON.',
        );
        raw[role] = value;
    }
    const build = raw.predecessorBuild;
    keys(build, [
        'kind',
        'sourceCommit',
        'sourceTree',
        'version',
        'artifact',
        'versionOnlyOverrides',
    ]);
    assert.equal(build.kind, 'synthetic-managed-predecessor');
    assert.equal(build.sourceCommit, expected.sourceCommit);
    assert.equal(build.sourceTree, expected.sourceTree);
    assert.equal(build.version, effect.priorVersion);
    assert.deepEqual(build.artifact, effect.priorArchive);
    keys(build.versionOnlyOverrides, ['packageJSON', 'lockJSON']);
    for (const value of Object.values(build.versionOnlyOverrides)) assert.match(value, sha256);

    const prior = installedSide(
        raw,
        records,
        'prior',
        effect.priorVersion,
        expected.sourceCommit,
        effect.retainedInventory,
        lineage.menu,
    );
    const active = installedSide(
        raw,
        records,
        'active',
        expected.version,
        expected.sourceCommit,
        effect.activeInventory,
        effect.activeMenu,
    );
    assert.equal(prior.journal.previousSHA256, null);
    assert.equal(active.journal.previousSHA256, prior.journal.candidateSHA256);
    assert.notEqual(active.journal.candidateSHA256, prior.journal.candidateSHA256);
    assert.notEqual(active.owner.transactionId, prior.owner.transactionId);
    for (const field of ['root', 'installationId', 'options'])
        assert.deepEqual(active.owner[field], prior.owner[field]);
    assert.equal(active.integration.path, prior.integration.path);
    assert.equal(active.journal.profile, prior.journal.profile);
    if (Object.hasOwn(effect, 'launch')) {
        for (const [role, name] of [
            ['Executable', 'app/diagnostic-hub'],
            ['Asar', 'app/resources/app.asar'],
        ]) {
            const member = active.manifest.files.find((file) => file.path === name);
            assert.equal(member?.kind, 'file');
            assert.deepEqual(effect.launch.payload['installed' + role], recordDigest(member));
        }
    }
}
