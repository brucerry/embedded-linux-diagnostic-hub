import test from 'node:test';
import assert from 'node:assert/strict';
import {
    mkdirSync,
    mkdtempSync,
    realpathSync,
    rmSync,
    writeFileSync,
    readFileSync,
    linkSync,
    symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { measurePair } from './measure-update-pair.mjs';
import { selectMember } from './extract-staged-payload.mjs';
const hex = (x) => createHash('sha256').update(x).digest('hex');
const asset = 'Diagnostic-Hub-Windows-x64-Setup.exe';
const exe = 'Diagnostic Hub.exe';
const names = ['fixture', 'candidate'];
function scenario(t, mutate = {}) {
    const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'hub-pair-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    names.forEach((lane, i) => {
        const out = join(root, lane, 'release'),
            p = join(out, 'win-unpacked');
        mkdirSync(join(p, 'resources'), { recursive: true });
        const version = ['0.6.0-ci.0', '0.6.0'][i];
        const commit = [
            'a21a377c4cdb55789073eecb73e37acaf91819ad',
            process.env.HUB_WINDOWS_SETUP_COMMIT,
        ][i];
        const asar = mutate.sameAsar ? 'same' : version;
        writeFileSync(join(p, 'resources', 'app.asar'), asar);
        writeFileSync(join(p, exe), 'same-exe');
        const row = (path, data) => ({
            kind: 'file',
            path,
            bytes: Buffer.byteLength(data),
            sha256: hex(data),
        });
        const files = [row('resources/app.asar', asar), row(exe, 'same-exe')];
        if (i && mutate.extraMember) files.push(row('resources/other.bin', 'independent member'));
        if (i && mutate.reserved) files.push(row('Uninstall Diagnostic Hub.exe', 'reserved'));
        if (i && mutate.duplicate) files.push(row('Resources/App.asar', asar));
        const payload = JSON.stringify({
            sourceCommit: commit,
            version,
            platform: 'win32',
            arch: 'x64',
            layout: 'windows-nsis',
            entryPoint: exe,
            files,
        });
        writeFileSync(join(p, 'diagnostic-hub-setup-payload.json'), payload);
        const binary = mutate.sameSetup ? 'same-setup' : 'test-only-' + version;
        writeFileSync(join(out, asset), binary);
        writeFileSync(
            join(out, asset + '.info.json'),
            JSON.stringify({
                asset,
                version,
                commit: i && mutate.wrongCommit ? '1'.repeat(40) : commit,
                bytes: Buffer.byteLength(binary),
                sha256: hex(binary),
                payloadManifestSHA256: hex(payload),
            }),
        );
    });
    return root;
}
test('distinct verified ASARs admit even with identical Electron entrypoints', (t) => {
    const r = measurePair(scenario(t));
    assert.equal(r.baseline.exeSHA256, r.successor.exeSHA256);
    assert.notEqual(r.baseline.asarSHA256, r.successor.asarSHA256);
    assert.equal(r.nativeUpdateVerified, false);
});
for (const flag of ['sameAsar', 'sameSetup', 'duplicate', 'wrongCommit', 'reserved'])
    test('refuses ' + flag, (t) => assert.throws(() => measurePair(scenario(t, { [flag]: true }))));
test('takes the distinct counts from the bound payload manifests', (t) => {
    const r = measurePair(scenario(t, { extraMember: true }));
    assert.equal(r.baseline.payloadMembers, 2);
    assert.equal(r.successor.payloadMembers, 3);
});
test('refuses same-size ASAR mutation', (t) => {
    const root = scenario(t);
    writeFileSync(
        join(root, 'candidate', 'release', 'win-unpacked', 'resources', 'app.asar'),
        '9.9.9',
    );
    assert.throws(() => measurePair(root));
});
test('refuses installer hardlink', (t) => {
    const root = scenario(t);
    linkSync(join(root, 'candidate', 'release', asset), join(root, 'hardlink'));
    assert.throws(() => measurePair(root));
});
test('refuses aliased sibling roots', (t) => {
    const root = scenario(t);
    rmSync(join(root, 'candidate'), { recursive: true });
    symlinkSync(
        join(root, 'fixture'),
        join(root, 'candidate'),
        process.platform === 'win32' ? 'junction' : 'dir',
    );
    assert.throws(() => measurePair(root));
});
test('accepts one exact bounded 7-Zip NSIS member and rejects aliases', () => {
    const member = '$PLUGINSDIR\\payload\\resources\\app.asar';
    const row = `Path = ${member}\r\nSize = 24\r\n`;
    assert.deepEqual(selectMember(row, 'resources/app.asar', 24), { entry: member, bytes: 24 });
    assert.throws(() => selectMember(row, 'resources/app.asar', 23));
    assert.throws(() =>
        selectMember(row.replace('app.asar', 'App.asar'), 'resources/app.asar', 24),
    );
    assert.throws(() => selectMember(`${row}\r\n${row}`, 'resources/app.asar', 24));
    assert.throws(() => selectMember(`${row}Size = 24\r\n`, 'resources/app.asar', 24));
});
