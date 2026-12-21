import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { constants, createReadStream } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, mkdtemp, open, readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { linuxObservationWindow, observeLinuxGzipTar } from '../lib/linux-archive-members.mjs';
import { normalizeLinuxPackagerCensus } from '../lib/linux-release-observation.mts';
import { readLinuxTarPermanentMembers } from '../lib/linux-permanent-member-modes.mjs';
import { SETUP_OWNER } from '../../electron/installation-maintenance.ts';
import { prepareLinuxPermanentEnvelope } from '../lib/linux-setup-envelope.ts';

/** Hosted package admission only; never launches setup or publishes any artifact. */
async function main() {
    assert.equal(process.argv.length, 2);
    assert.equal(process.platform, 'linux');
    assert.equal(process.arch, 'x64');
    const uid = process.getuid!();
    assert.ok(uid > 0 && uid === process.geteuid!());
    const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    assert.match(sourceCommit, /^[a-f0-9]{40}$/);
    assert.equal(sourceCommit, process.env.GITHUB_SHA);
    const version = JSON.parse(await readFile('package.json', 'utf8')).version;
    const home = await mkdtemp(path.join(await realpath(homedir()), '.hub-package-'));
    await chmod(home, 0o700);
    const asset = 'Diagnostic-Hub-linux-x64.tar.gz';
    const archivePath = path.join(home, asset);
    const original = path.resolve('release', asset);
    const archiveStat = await lstat(original);
    assert.ok(archiveStat.isFile() && archiveStat.nlink === 1 && archiveStat.size > 0 &&
        archiveStat.size <= 2 * 1024 ** 3);
    await copyFile(original, archivePath, constants.COPYFILE_EXCL);
    const owned = await open(archivePath, constants.O_RDONLY | constants.O_NOFOLLOW);
    let archive;
    let files;
    try {
        const before = await owned.stat();
        assert.ok(before.isFile() && before.nlink === 1 && before.size === archiveStat.size);
        const stream = () => createReadStream(archivePath, { fd: owned.fd, autoClose: false, start: 0 });
        const digest = createHash('sha256');
        for await (const bytes of stream()) digest.update(bytes);
        archive = { bytes: before.size, sha256: digest.digest('hex') };
        const start = performance.now();
        const window = linuxObservationWindow({
            requestId: randomBytes(16).toString('hex'), startedMs: start,
            deadlineMs: start + 120_000, now: () => performance.now(),
        });
        const census = await observeLinuxGzipTar(stream(), archive, window);
        const originalAfter = await owned.stat();
        assert.deepEqual([originalAfter.dev, originalAfter.ino, originalAfter.size, originalAfter.ctimeMs],
            [before.dev, before.ino, before.size, before.ctimeMs]);
        files = normalizeLinuxPackagerCensus(census, asset).payloadEntries
            .filter((entry) => entry.kind === 'file')
            .map(({ path, bytes, sha256, mode }) => ({ path, bytes, sha256, mode }))
            .sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    } finally {
        await owned.close();
    }
    const unpacked = path.join(home, 'archive');
    await mkdir(unpacked, { mode: 0o700 });
    const outputRoot = path.join(home, 'envelope');
    await readLinuxTarPermanentMembers(archivePath, { expected: archive, async consume(fd, root) {
        const extraction = spawnSync('/usr/bin/tar', [
            '--no-same-owner', '--no-same-permissions', '-xzf', '-', '-C', unpacked,
        ], { stdio: [fd, 'pipe', 'pipe'], timeout: 60_000 });
        assert.equal(extraction.status, 0, 'original archive extraction failed');
        const sourceRoot = path.join(unpacked, root);
        const result = await prepareLinuxPermanentEnvelope({
            platform: 'linux', arch: 'x64', uid, euid: uid, home, sourceRoot, outputRoot,
            archivePath, archive: { asset, ...archive }, layout: 'flat-linux-portable',
            version, sourceCommit, files,
            inventorySHA256: createHash('sha256').update(JSON.stringify(files)).digest('hex'),
        });
        assert.equal(result.status, 'prepared-install-envelope');
        const installedEntry = path.join(outputRoot, 'app/resources/linux-setup-install.cjs');
        assert.deepEqual(await readFile(installedEntry),
            await readFile(path.join(sourceRoot, 'resources/linux-setup-install.cjs')));
    } });
    process.stdout.write('PACKAGED_PERMANENT_ENVELOPE_MATCHED_ORIGINAL\n');
    // Explicit runner-only fresh scratch profile. Precreate XDG applications;
    // first-use discovery and automatic launch are separate checks.
    await mkdir(path.join(home, 'config'), { mode: 0o700 });
    await mkdir(path.join(home, 'data', 'applications'), { recursive: true, mode: 0o700 });
    const installed = path.join(home, 'installed');
    const setup = spawnSync('/usr/bin/python3', [
        '-I', '-B', path.resolve('scripts/ci/linux-menu-packaged-install-pty.py'),
        home, installed, version,
    ], { timeout: 115_000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (setup.stderr) process.stderr.write(setup.stderr);
    assert.equal(setup.status, 0, 'isolated packaged menu installation did not complete');
    assert.match(setup.stdout, /PACKAGED_MENU_INSTALL_EXPLICIT_CONFIRMATION_OK/);
    const owner = JSON.parse(await readFile(path.join(installed, SETUP_OWNER), 'utf8'));
    assert.equal(owner.root, installed);
    assert.equal(owner.options.startMenu, true);
    assert.equal(owner.options.launch, false);
    assert.equal(owner.integrations.length, 1);
    const menu = owner.integrations[0];
    const menuDir = path.join(home, 'data', 'applications');
    assert.equal(path.dirname(menu.path), menuDir);
    assert.equal(menu.installationId, owner.installationId);
    const menuFile = await lstat(menu.path);
    assert.ok(menuFile.isFile() && menuFile.nlink === 1 && menuFile.uid === uid);
    const bytes = await readFile(menu.path);
    assert.equal(bytes.length, menu.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), menu.sha256);
    assert.deepEqual(await readFile(path.join(installed, 'app/resources/app.asar')),
        await readFile(path.join(outputRoot, 'app/resources/app.asar')));
    process.stdout.write('PACKAGED_MENU_INSTALLED_OWNER_SHORTCUT_AND_PAYLOAD_MATCHED\n');
}
await main();
