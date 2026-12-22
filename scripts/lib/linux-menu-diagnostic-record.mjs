import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const sha256 = /^[a-f0-9]{64}$/;
const git = /^[a-f0-9]{40}$/;
const keys = (object, expected) => {
    assert.ok(object && typeof object === 'object' && !Array.isArray(object));
    assert.deepEqual(Object.keys(object).sort(), [...expected].sort());
};
const digest = (value) => {
    keys(value, ['bytes', 'sha256']);
    assert.ok(Number.isSafeInteger(value.bytes) && value.bytes > 0);
    assert.match(value.sha256, sha256);
};

/** Diagnostic bytes only, not a complete installer receipt or a release pass. */
export function inspectLinuxMenuDiagnostic(value, expected) {
    keys(value, [
        'schemaVersion',
        'kind',
        'status',
        'releaseAcceptance',
        'version',
        'sourceCommit',
        'sourceTree',
        'runId',
        'runAttempt',
        'platform',
        'arch',
        'package',
        'install',
        'remove',
    ]);
    assert.equal(value.schemaVersion, 1);
    assert.equal(value.kind, 'native-linux-menu-diagnostic');
    assert.equal(value.status, 'diagnostic-only');
    assert.equal(value.releaseAcceptance, false);
    for (const field of [
        'version',
        'sourceCommit',
        'sourceTree',
        'runId',
        'runAttempt',
        'platform',
        'arch',
    ])
        assert.equal(value[field], expected[field], 'Wrong Linux diagnostic ' + field);
    assert.match(value.sourceCommit, git);
    assert.match(value.sourceTree, git);
    assert.match(value.runId, /^[1-9][0-9]*$/);
    assert.match(value.runAttempt, /^[1-9][0-9]*$/);
    assert.equal(value.platform, 'linux');
    assert.equal(value.arch, 'x64');
    assert.deepEqual(value.package, expected.package);
    keys(value.package, ['name', 'bytes', 'sha256']);
    assert.equal(value.package.name, 'Diagnostic-Hub-linux-x64.tar.gz');
    digest({ bytes: value.package.bytes, sha256: value.package.sha256 });
    keys(value.install, [
        'archiveCopy',
        'envelopePayload',
        'installedPayload',
        'manifest',
        'owner',
        'journal',
        'shortcut',
        'declaredShortcut',
        'explicitInstallExit',
    ]);
    for (const field of [
        'archiveCopy',
        'envelopePayload',
        'installedPayload',
        'manifest',
        'owner',
        'journal',
        'shortcut',
        'declaredShortcut',
    ])
        digest(value.install[field]);
    assert.deepEqual(value.install.archiveCopy, {
        bytes: value.package.bytes,
        sha256: value.package.sha256,
    });
    assert.deepEqual(value.install.installedPayload, value.install.envelopePayload);
    assert.deepEqual(value.install.shortcut, value.install.declaredShortcut);
    assert.equal(value.install.explicitInstallExit, 0);
    keys(value.remove, [
        'explicitRemoveExit',
        'payloadAbsent',
        'shortcutAbsent',
        'unrelatedBefore',
        'unrelatedAfter',
        'profileBefore',
        'profileAfter',
        'archivedJournal',
    ]);
    for (const field of [
        'unrelatedBefore',
        'unrelatedAfter',
        'profileBefore',
        'profileAfter',
        'archivedJournal',
    ])
        digest(value.remove[field]);
    assert.equal(value.remove.explicitRemoveExit, 0);
    assert.equal(value.remove.payloadAbsent, true);
    assert.equal(value.remove.shortcutAbsent, true);
    assert.deepEqual(value.remove.unrelatedAfter, value.remove.unrelatedBefore);
    assert.deepEqual(value.remove.profileAfter, value.remove.profileBefore);
    assert.deepEqual(value.remove.archivedJournal, value.install.journal);
    return {
        status: 'diagnostic-only',
        releaseAcceptance: false,
        observed: ['install', 'owned-integrations', 'remove', 'profile-preservation'],
        unverified: [
            'offline-launch',
            'busy-refusal',
            'repair',
            'update-distinct-version',
            'interrupted-recovery',
            'report-preservation',
            'appimage-layout',
            'independent-review',
        ],
    };
}

export function parseLinuxMenuDiagnostic(bytes, expected) {
    assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= 128 * 1024);
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    const record = JSON.parse(text);
    assert.equal(JSON.stringify(record) + '\n', text, 'Require canonical diagnostic bytes.');
    const observation = inspectLinuxMenuDiagnostic(record, expected);
    return {
        ...observation,
        bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
    };
}
