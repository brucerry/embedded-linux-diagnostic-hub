import assert from 'node:assert/strict';
import test from 'node:test';
import {
    inspectLinuxMenuDiagnostic,
    parseLinuxMenuDiagnostic,
} from '../scripts/lib/linux-menu-diagnostic-record.mjs';
const hash = (char, bytes = 9) => ({ bytes, sha256: char.repeat(64) });
const fixture = () => {
    const packageRecord = { name: 'Diagnostic-Hub-linux-x64.tar.gz', ...hash('a', 100) };
    const expected = {
        version: '0.6.0',
        sourceCommit: 'a'.repeat(40),
        sourceTree: 'b'.repeat(40),
        runId: '12',
        runAttempt: '1',
        platform: 'linux',
        arch: 'x64',
        package: packageRecord,
    };
    const record = {
        schemaVersion: 1,
        kind: 'native-linux-menu-diagnostic',
        status: 'diagnostic-only',
        releaseAcceptance: false,
        ...expected,
        install: {
            archiveCopy: hash('a', 100),
            envelopePayload: hash('b'),
            installedPayload: hash('b'),
            manifest: hash('c'),
            owner: hash('d'),
            journal: hash('e'),
            shortcut: hash('f'),
            declaredShortcut: hash('f'),
            explicitInstallExit: 0,
        },
        remove: {
            explicitRemoveExit: 0,
            payloadAbsent: true,
            shortcutAbsent: true,
            unrelatedBefore: hash('1'),
            unrelatedAfter: hash('1'),
            profileBefore: hash('2'),
            profileAfter: hash('2'),
            archivedJournal: hash('e'),
        },
    };
    return { record, expected: structuredClone(expected) };
};
test('native menu diagnostic never admits the full installer', () => {
    const { record, expected } = fixture();
    const result = parseLinuxMenuDiagnostic(Buffer.from(JSON.stringify(record) + '\n'), expected);
    assert.equal(result.releaseAcceptance, false);
    assert.ok(result.unverified.includes('report-preservation'));
});
test('bind exact run, archive, installed payload, shortcut, original journal and preserved bytes', () => {
    const mutations = [
        (r) => {
            r.runId = '13';
        },
        (r) => {
            r.releaseAcceptance = true;
        },
        (r) => {
            r.package.sha256 = 'c'.repeat(64);
        },
        (r) => {
            r.install.archiveCopy = hash('c', 100);
        },
        (r) => {
            r.install.installedPayload = hash('c');
        },
        (r) => {
            r.install.declaredShortcut = hash('c');
        },
        (r) => {
            r.remove.payloadAbsent = false;
        },
        (r) => {
            r.remove.shortcutAbsent = false;
        },
        (r) => {
            r.remove.archivedJournal = hash('a');
        },
        (r) => {
            r.remove.profileAfter = hash('3');
        },
        (r) => {
            r.remove.unrelatedAfter = hash('3');
        },
        (r) => {
            r.remove.explicitRemoveExit = 1;
        },
    ];
    for (const mutate of mutations) {
        const { record, expected } = fixture();
        mutate(record);
        assert.throws(() => inspectLinuxMenuDiagnostic(record, expected));
    }
    const { record, expected } = fixture();
    assert.throws(() =>
        parseLinuxMenuDiagnostic(Buffer.from(JSON.stringify(record, null, 2)), expected),
    );
});
