import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    createReadStream,
    lstatSync,
    mkdirSync,
    readFileSync,
    realpathSync,
    writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const asset = 'Diagnostic-Hub-Windows-x64-Setup.exe';
const descriptor = 'diagnostic-hub-setup-payload.json';
const exe = 'Diagnostic Hub.exe';
const asar = 'resources/app.asar';
const maxSetup = 256 * 1024 ** 2;
const maxMember = 512 * 1024 ** 2;
const prefix = '$PLUGINSDIR/payload/';
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

function ordinary(file, maximum) {
    const stat = lstatSync(file);
    assert.ok(
        stat.isFile() &&
            !stat.isSymbolicLink() &&
            stat.nlink === 1 &&
            stat.size > 0 &&
            stat.size <= maximum,
    );
    assert.equal(realpathSync.native(file).toLowerCase(), file.toLowerCase());
    return stat;
}

async function setupIdentity(file) {
    const before = ordinary(file, maxSetup);
    const digest = createHash('sha256');
    for await (const bytes of createReadStream(file)) digest.update(bytes);
    const after = ordinary(file, maxSetup);
    assert.deepEqual(
        [after.dev, after.ino, after.size, after.ctimeMs, after.mtimeMs],
        [before.dev, before.ino, before.size, before.ctimeMs, before.mtimeMs],
    );
    return { bytes: before.size, sha256: digest.digest('hex') };
}

export function selectMember(listing, relativePath, maximum) {
    const key = prefix + relativePath;
    const blocks = listing.split(/\r?\n\r?\n/).map((block) => block.split(/\r?\n/));
    const matches = blocks.flatMap((lines) =>
        lines
            .filter(
                (line) =>
                    line.startsWith('Path = ') &&
                    line.slice(7).replaceAll('\\', '/').toLowerCase() === key.toLowerCase(),
            )
            .map((line) => ({ line, lines })),
    );
    assert.equal(matches.length, 1, 'Expected one exact NSIS payload member');
    const [{ line, lines }] = matches;
    const entry = line.slice(7);
    assert.equal(entry.replaceAll('\\', '/'), key);
    const sizeFields = lines.filter((value) => value.startsWith('Size = '));
    assert.equal(sizeFields.length, 1);
    assert.match(sizeFields[0], /^Size = [1-9][0-9]{0,9}$/);
    const bytes = Number(sizeFields[0].slice(7));
    assert.ok(bytes <= maximum, 'NSIS member exceeds its bound');
    return { entry, bytes };
}

async function extract(reader, release) {
    assert.equal(process.platform, 'win32');
    assert.equal(process.arch, 'x64');
    assert.equal(path.basename(reader).toLowerCase(), '7z.exe');
    for (const [file, size, sha256] of [
        [reader, 574464, 'dc0493429fe28136fcb177a0e77c9875cbb3b0bff5f2f8eeba4df302e98cef76'],
        [
            path.join(path.dirname(reader), '7z.dll'),
            1897984,
            '500db9eb17f3c21b729ba41dd02ecfe1823da05028c7e4ba129084cc74cc364e',
        ],
    ]) {
        assert.equal(ordinary(file, size).size, size);
        assert.equal(hash(readFileSync(file)), sha256);
    }
    const installer = path.join(release, asset);
    const infoPath = installer + '.info.json';
    ordinary(infoPath, 16384);
    const info = JSON.parse(readFileSync(infoPath, 'utf8'));
    const expected = { bytes: info.bytes, sha256: process.env.HUB_WINDOWS_SETUP_SHA256 };
    assert.equal(info.sha256, expected.sha256);
    assert.equal(info.commit, process.env.HUB_WINDOWS_SETUP_COMMIT);
    assert.equal(info.payloadManifestSHA256, process.env.HUB_WINDOWS_PAYLOAD_SHA256);
    assert.deepEqual(await setupIdentity(installer), expected);
    function command(args, cap) {
        const result = spawnSync(reader, args, {
            encoding: null,
            timeout: 60000,
            maxBuffer: cap,
            windowsHide: true,
            shell: false,
        });
        assert.ok(
            !result.error && result.status === 0 && !result.signal,
            'Pinned NSIS reader failed',
        );
        assert.ok(result.stdout.length > 0 && result.stdout.length <= cap);
        return result.stdout;
    }
    assert.match(command(['i'], 131072).toString('utf8'), /\bNsis\s+nsis\s+/i);
    const listing = command(['l', '-slt', '-tNsis', '--', installer], 512 * 1024).toString('utf8');
    function member(relativePath, limit) {
        const { entry, bytes } = selectMember(listing, relativePath, limit);
        const contents = command(
            ['x', '-so', '-bd', '-spd', '-tNsis', '--', installer, entry],
            bytes + 65536,
        );
        assert.equal(contents.length, bytes);
        return contents;
    }
    const manifest = member(descriptor, 131072);
    assert.equal(hash(manifest), info.payloadManifestSHA256);
    const payload = JSON.parse(manifest.toString('utf8'));
    assert.equal(payload.sourceCommit, info.commit);
    assert.equal(payload.version, info.version);
    assert.equal(payload.layout, 'windows-nsis');
    const dest = path.join(release, 'win-unpacked');
    mkdirSync(dest);
    mkdirSync(path.join(dest, 'resources'));
    writeFileSync(path.join(dest, descriptor), manifest, { flag: 'wx' });
    for (const entry of [exe, asar]) {
        const rows = payload.files.filter((row) => row.path.toLowerCase() === entry.toLowerCase());
        assert.equal(rows.length, 1);
        assert.equal(rows[0].path, entry);
        const contents = member(entry, maxMember);
        assert.equal(contents.length, rows[0].bytes);
        assert.equal(hash(contents), rows[0].sha256);
        writeFileSync(path.join(dest, entry), contents, { flag: 'wx' });
    }
    assert.deepEqual(await setupIdentity(installer), expected);
    console.log(
        JSON.stringify({
            kind: 'frozen-nsis-payload-readback',
            sourceCommit: info.commit,
            setupSHA256: expected.sha256,
            payloadManifestSHA256: info.payloadManifestSHA256,
            releaseAcceptance: false,
        }),
    );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    assert.equal(process.argv.length, 4);
    await extract(path.resolve(process.argv[2]), path.resolve(process.argv[3]));
}
