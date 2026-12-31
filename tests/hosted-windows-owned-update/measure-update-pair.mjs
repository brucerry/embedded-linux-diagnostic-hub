import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
    constants,
    lstatSync,
    openSync,
    closeSync,
    fstatSync,
    readSync,
    realpathSync,
} from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
const frozen = process.env.HUB_WINDOWS_SETUP_COMMIT;
assert.match(frozen, /^[a-f0-9]{40}$/);
assert.equal(frozen, process.env.GITHUB_SHA);
const fixture = 'a21a377c4cdb55789073eecb73e37acaf91819ad';
const setup = 'Diagnostic-Hub-Windows-x64-Setup.exe';
const hashPattern = /^[a-f0-9]{64}$/;
const boundPath = (root, ...parts) => {
    assert.equal(realpathSync.native(root).toLowerCase(), root.toLowerCase());
    let path = root;
    for (const component of parts) {
        path = join(path, component);
        const stat = lstatSync(path);
        assert.ok(!stat.isSymbolicLink(), 'Alias in package path');
        assert.equal(
            realpathSync.native(path).toLowerCase(),
            path.toLowerCase(),
            'Noncanonical package path',
        );
    }
    return path;
};
const snapshot = (s) => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs, s.nlink];
function read(path, max, collect = false) {
    const start = lstatSync(path, { bigint: true });
    assert.ok(start.isFile() && start.nlink === 1n && start.size > 0n && start.size <= BigInt(max));
    const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
        assert.deepEqual(snapshot(fstatSync(fd, { bigint: true })), snapshot(start));
        const chunk = Buffer.alloc(1 << 20),
            sha = createHash('sha256'),
            chunks = [];
        let left = Number(start.size);
        while (left) {
            const n = readSync(fd, chunk, 0, Math.min(left, chunk.length), null);
            assert.ok(n > 0, 'File shortened during read');
            left -= n;
            sha.update(chunk.subarray(0, n));
            if (collect) chunks.push(Buffer.from(chunk.subarray(0, n)));
        }
        assert.equal(readSync(fd, chunk, 0, 1, null), 0);
        assert.deepEqual(snapshot(fstatSync(fd, { bigint: true })), snapshot(start));
        assert.deepEqual(snapshot(lstatSync(path, { bigint: true })), snapshot(start));
        return {
            bytes: Number(start.size),
            sha256: sha.digest('hex'),
            data: collect ? Buffer.concat(chunks) : undefined,
        };
    } finally {
        closeSync(fd);
    }
}
function measure(root, version, commit) {
    const path = (...components) => boundPath(root, 'release', ...components);
    const info = JSON.parse(read(path(setup + '.info.json'), 2048, true).data);
    const installer = read(path(setup), 256 << 20);
    assert.equal(info.asset, setup);
    assert.equal(info.version, version);
    assert.equal(info.commit, commit);
    assert.equal(info.bytes, installer.bytes);
    assert.equal(info.sha256, installer.sha256);
    const packed = (...components) => path('win-unpacked', ...components);
    const payload = read(packed('diagnostic-hub-setup-payload.json'), 131072, true);
    assert.equal(info.payloadManifestSHA256, payload.sha256);
    const record = JSON.parse(payload.data);
    assert.equal(record.sourceCommit, commit);
    assert.equal(record.version, version);
    assert.equal(record.platform, 'win32');
    assert.equal(record.arch, 'x64');
    assert.equal(record.layout, 'windows-nsis');
    assert.equal(record.entryPoint, 'Diagnostic Hub.exe');
    assert.ok(
        Array.isArray(record.files) && record.files.length >= 2 && record.files.length < 20000,
    );
    const members = new Map();
    for (const member of record.files) {
        assert.equal(member.kind, 'file');
        assert.ok(
            typeof member.path === 'string' &&
                member.path.length <= 1024 &&
                member.path
                    .split('/')
                    .every(
                        (part) =>
                            part &&
                            part !== '.' &&
                            part !== '..' &&
                            /^[A-Za-z0-9_.+ ()-]+$/.test(part),
                    ),
        );
        const key = member.path.toLowerCase();
        assert.ok(!members.has(key), 'Duplicate payload member');
        assert.ok(
            Number.isSafeInteger(member.bytes) && member.bytes >= 0 && member.bytes <= 2 ** 31,
        );
        assert.match(member.sha256, hashPattern);
        members.set(key, member);
    }
    for (const reserved of [
        'diagnostic-hub-setup-payload.json',
        'uninstall diagnostic hub.exe',
        '.diagnostic-hub-release.json',
        '.diagnostic-hub-ownership.json',
        '.diagnostic-hub-installation.json',
    ]) {
        assert.ok(!members.has(reserved), 'Unexpected reserved payload member');
    }
    const artifact = (entry, ...components) => {
        const member = members.get(entry.toLowerCase());
        assert.equal(member?.path, entry);
        const actual = read(packed(...components), 512 << 20);
        assert.equal(member.bytes, actual.bytes);
        assert.equal(member.sha256, actual.sha256);
        return actual.sha256;
    };
    return {
        commit,
        version,
        setupSHA256: installer.sha256,
        payloadSHA256: payload.sha256,
        payloadMembers: members.size,
        exeSHA256: artifact('Diagnostic Hub.exe', 'Diagnostic Hub.exe'),
        asarSHA256: artifact('resources/app.asar', 'resources', 'app.asar'),
    };
}
export function measurePair(workspace) {
    const home = resolve(workspace);
    const first = boundPath(home, 'fixture'),
        next = boundPath(home, 'candidate');
    assert.equal(dirname(first), dirname(next));
    assert.notEqual(
        realpathSync.native(first).toLowerCase(),
        realpathSync.native(next).toLowerCase(),
    );
    const baseline = measure(first, '0.6.0-ci.0', fixture);
    const successor = measure(next, '0.6.0', frozen);
    // Electron entrypoints may be byte-identical. The version-bearing ASAR is not.
    for (const k of ['setupSHA256', 'payloadSHA256', 'asarSHA256'])
        assert.notEqual(baseline[k], successor[k]);
    return {
        scope: 'same-hosted-job-measurement',
        baseline,
        successor,
        nativeUpdateVerified: false,
    };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    assert.equal(process.argv.length, 3);
    process.stdout.write(JSON.stringify(measurePair(process.argv[2])) + '\n');
}
