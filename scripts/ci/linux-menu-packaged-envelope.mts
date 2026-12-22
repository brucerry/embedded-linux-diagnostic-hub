import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { constants, createReadStream } from 'node:fs';
import {
    chmod,
    copyFile,
    lstat,
    mkdir,
    mkdtemp,
    open,
    readFile,
    realpath,
    writeFile,
} from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { linuxObservationWindow, observeLinuxGzipTar } from '../lib/linux-archive-members.mjs';
import { normalizeLinuxPackagerCensus } from '../lib/linux-release-observation.mts';
import { readLinuxTarPermanentMembers } from '../lib/linux-permanent-member-modes.mjs';
import { maintenancePaths, SETUP_OWNER } from '../../electron/installation-maintenance.ts';
import {
    INSTALLATION_MANIFEST,
    INSTALLATION_RECORD,
    validateInstallationManifest,
    validateInstallationRecord,
} from '../../shared/installation.ts';
import { prepareLinuxPermanentEnvelope } from '../lib/linux-setup-envelope.ts';
import { parseLinuxMenuDiagnostic } from '../lib/linux-menu-diagnostic-record.mjs';
import { _electron, expect } from '@playwright/test';
import { checkedLinuxSetupReadiness } from '../../electron/linux-setup-readiness.ts';
import type {} from '../../shared/types.ts';

const digest = (bytes: Buffer) => ({
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
});
async function artifactDigest(file: string) {
    const fd = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
        const before = await fd.stat();
        assert.ok(
            before.isFile() &&
                before.nlink === 1 &&
                before.size > 0 &&
                before.size <= 2 * 1024 ** 3,
        );
        const sha = createHash('sha256');
        let count = 0;
        for await (const bytes of createReadStream(file, {
            fd: fd.fd,
            autoClose: false,
            start: 0,
        })) {
            count += bytes.length;
            assert.ok(count <= before.size);
            sha.update(bytes);
        }
        const after = await fd.stat();
        assert.deepEqual(
            [after.dev, after.ino, after.size, after.ctimeMs, after.mtimeMs],
            [before.dev, before.ino, before.size, before.ctimeMs, before.mtimeMs],
        );
        assert.equal(count, before.size);
        return { bytes: count, sha256: sha.digest('hex') };
    } finally {
        await fd.close();
    }
}

/** Hosted package admission only; never launches setup or publishes any artifact. */
async function main() {
    process.stdout.write('PACKAGED_OFFLINE_ENVELOPE_ENTRY\n');
    assert.equal(process.argv.length, 2);
    assert.equal(process.platform, 'linux');
    assert.equal(process.arch, 'x64');
    const uid = process.getuid!();
    assert.ok(uid > 0 && uid === process.geteuid!());
    const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    assert.match(sourceCommit, /^[a-f0-9]{40}$/);
    assert.equal(sourceCommit, process.env.GITHUB_SHA);
    const sourceTree = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], {
        encoding: 'utf8',
    }).trim();
    const runId = process.env.GITHUB_RUN_ID!,
        runAttempt = process.env.GITHUB_RUN_ATTEMPT!;
    assert.match(runId, /^[1-9][0-9]*$/);
    assert.equal(runAttempt, '1');
    const version = JSON.parse(await readFile('package.json', 'utf8')).version;
    const home = await mkdtemp(path.join(await realpath(homedir()), '.hub-package-'));
    await chmod(home, 0o700);
    const asset = 'Diagnostic-Hub-linux-x64.tar.gz';
    const archivePath = path.join(home, asset);
    const original = path.resolve('release', asset);
    const archiveStat = await lstat(original);
    assert.ok(
        archiveStat.isFile() &&
            archiveStat.nlink === 1 &&
            archiveStat.size > 0 &&
            archiveStat.size <= 2 * 1024 ** 3,
    );
    process.stdout.write('PACKAGED_OFFLINE_ARCHIVE_DIGEST_START\n');
    const originalDigest = await artifactDigest(original);
    await copyFile(original, archivePath, constants.COPYFILE_EXCL);
    const owned = await open(archivePath, constants.O_RDONLY | constants.O_NOFOLLOW);
    let archive;
    let files;
    try {
        const before = await owned.stat();
        assert.ok(before.isFile() && before.nlink === 1 && before.size === archiveStat.size);
        const stream = () =>
            createReadStream(archivePath, { fd: owned.fd, autoClose: false, start: 0 });
        const digest = createHash('sha256');
        for await (const bytes of stream()) digest.update(bytes);
        archive = { bytes: before.size, sha256: digest.digest('hex') };
        assert.deepEqual(archive, originalDigest);
        const start = performance.now();
        const window = linuxObservationWindow({
            requestId: randomBytes(16).toString('hex'),
            startedMs: start,
            deadlineMs: start + 120_000,
            now: () => performance.now(),
        });
        process.stdout.write('PACKAGED_OFFLINE_CENSUS_START\n');
        const census = await observeLinuxGzipTar(stream(), archive, window);
        const originalAfter = await owned.stat();
        assert.deepEqual(
            [originalAfter.dev, originalAfter.ino, originalAfter.size, originalAfter.ctimeMs],
            [before.dev, before.ino, before.size, before.ctimeMs],
        );
        files = normalizeLinuxPackagerCensus(census, asset)
            .payloadEntries.filter((entry) => entry.kind === 'file')
            .map(({ path, bytes, sha256, mode }) => ({ path, bytes, sha256, mode }))
            .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    } finally {
        await owned.close();
    }
    const unpacked = path.join(home, 'archive');
    await mkdir(unpacked, { mode: 0o700 });
    const outputRoot = path.join(home, 'envelope');
    process.stdout.write('PACKAGED_OFFLINE_ENVELOPE_PREPARE_START\n');
    await readLinuxTarPermanentMembers(archivePath, {
        expected: archive,
        async consume(fd, root) {
            const extraction = spawnSync(
                '/usr/bin/tar',
                ['--no-same-owner', '--no-same-permissions', '-xzf', '-', '-C', unpacked],
                { stdio: [fd, 'pipe', 'pipe'], timeout: 60_000 },
            );
            assert.equal(extraction.status, 0, 'original archive extraction failed');
            const sourceRoot = path.join(unpacked, root);
            const result = await prepareLinuxPermanentEnvelope({
                platform: 'linux',
                arch: 'x64',
                uid,
                euid: uid,
                home,
                sourceRoot,
                outputRoot,
                archivePath,
                archive: { asset, ...archive },
                layout: 'flat-linux-portable',
                version,
                sourceCommit,
                files,
                inventorySHA256: createHash('sha256').update(JSON.stringify(files)).digest('hex'),
            });
            assert.equal(result.status, 'prepared-install-envelope');
            const installedEntry = path.join(outputRoot, 'app/resources/linux-setup-install.cjs');
            assert.deepEqual(
                await readFile(installedEntry),
                await readFile(path.join(sourceRoot, 'resources/linux-setup-install.cjs')),
            );
        },
    });
    process.stdout.write('PACKAGED_PERMANENT_ENVELOPE_MATCHED_ORIGINAL\n');
    // Explicit runner-only fresh scratch profile. Precreate XDG applications;
    // first-use discovery and automatic launch are separate checks.
    await mkdir(path.join(home, 'config'), { mode: 0o700 });
    await mkdir(path.join(home, 'data', 'applications'), { recursive: true, mode: 0o700 });
    const installed = path.join(home, 'installed');
    const setup = spawnSync(
        '/usr/bin/python3',
        [
            '-I',
            '-B',
            path.resolve('scripts/ci/linux-menu-packaged-install-pty.py'),
            home,
            installed,
            version,
        ],
        { timeout: 115_000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    if (setup.stderr) process.stderr.write(setup.stderr);
    assert.equal(setup.status, 0, 'isolated packaged menu installation did not complete');
    assert.match(setup.stdout, /PACKAGED_MENU_INSTALL_EXPLICIT_CONFIRMATION_OK/);
    const rawOwner = await readFile(path.join(installed, SETUP_OWNER));
    const owner = JSON.parse(rawOwner.toString('utf8'));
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
    const installedPayload = await artifactDigest(path.join(installed, 'app/resources/app.asar'));
    const envelopePayload = await artifactDigest(path.join(outputRoot, 'app/resources/app.asar'));
    assert.deepEqual(installedPayload, envelopePayload);
    process.stdout.write('PACKAGED_MENU_INSTALLED_OWNER_SHORTCUT_AND_PAYLOAD_MATCHED\n');
    // Fresh installation, not Finalize. Authenticate the observed install record
    // against this scratch install, never convert it into a completed archive.
    const rawManifest = await readFile(path.join(installed, INSTALLATION_MANIFEST));
    const manifest = validateInstallationManifest(JSON.parse(rawManifest.toString('utf8')));
    const record = validateInstallationRecord(
        JSON.parse(await readFile(path.join(installed, INSTALLATION_RECORD), 'utf8')),
    );
    assert.equal(manifest.sourceCommit, sourceCommit);
    assert.equal(record.installationId, owner.installationId);
    assert.equal(record.manifestSHA256, createHash('sha256').update(rawManifest).digest('hex'));
    const activePath = maintenancePaths(installed).journal;
    const active = await lstat(activePath);
    assert.ok(
        active.isFile() &&
            active.uid === uid &&
            active.nlink === 1 &&
            (active.mode & 0o7777) === 0o600 &&
            active.size > 0 &&
            active.size <= 8192,
    );
    const rawJournal = await readFile(activePath);
    const journal = JSON.parse(rawJournal.toString('utf8'));
    assert.equal(journal.root, installed);
    assert.equal(journal.installationId, owner.installationId);
    assert.equal(journal.transactionId, owner.transactionId);
    assert.equal(journal.phase, 'candidate-active');
    assert.equal(journal.menu.phase, 'applied');
    assert.deepEqual(journal.menu.after, menu);
    assert.equal(
        journal.candidateSHA256,
        createHash('sha256').update(JSON.stringify(manifest)).digest('hex'),
    );
    process.stdout.write('PACKAGED_ACTIVE_INSTALL_JOURNAL_MATCHED_NOT_FINALIZED\n');
    const other = path.join(menuDir, 'unrelated.desktop');
    await writeFile(other, 'unrelated sentinel', { flag: 'wx', mode: 0o644 });
    const profile = path.join(home, 'config', 'DiagnosticHub', 'profiles', owner.installationId);
    await mkdir(profile, { recursive: true, mode: 0o700 });
    const marker = path.join(profile, 'keep');
    await writeFile(marker, 'profile sentinel', { flag: 'wx', mode: 0o600 });
    const unrelatedBefore = digest(await readFile(other));
    const profileBefore = digest(await readFile(marker));
    // Real installed launch with only loopback in the runner-owned network namespace.
    const devices = (await readFile('/proc/net/dev', 'utf8'))
        .split('\n')
        .slice(2)
        .filter((line) => line.includes(':'))
        .map((line) => line.split(':')[0].trim());
    assert.deepEqual(devices, ['lo']);
    const launcher = path.join(installed, 'app/AppRun');
    assert.equal(await realpath(launcher), launcher);
    process.stdout.write('PACKAGED_OFFLINE_SANDBOX_LAUNCH_START\n');
    const desktop = await _electron.launch({
        executablePath: launcher,
        chromiumSandbox: true,
        args: [],
        env: {
            PATH: '/usr/bin:/bin',
            LANG: 'C.UTF-8',
            HOME: home,
            XDG_CONFIG_HOME: path.join(home, 'config'),
            XDG_DATA_HOME: path.join(home, 'data'),
            DISPLAY: process.env.DISPLAY!,
            ...(process.env.XAUTHORITY ? { XAUTHORITY: process.env.XAUTHORITY } : {}),
        },
        timeout: 45000,
    });
    const child = desktop.process();
    let launchObservation;
    try {
        process.stdout.write('PACKAGED_OFFLINE_LAUNCHED_WAITING_WINDOW\n');
        const page = await desktop.firstWindow({ timeout: 30_000 });
        await expect(page.getByRole('heading', { name: 'Device overview' })).toBeVisible({
            timeout: 30000,
        });
        await expect(page.getByText('NOT CONNECTED', { exact: true })).toBeVisible();
        assert.equal(new URL(page.url()).protocol, 'app:');
        const info = await page.evaluate(() => window.diagnosticHub!.readUpdateInfo!());
        assert.equal(info.currentVersion, version);
        assert.equal(info.installation?.id, owner.installationId);
        assert.equal(info.installation?.profilePath, profile);
        const readiness = checkedLinuxSetupReadiness(info.installation?.linuxSetupReadiness);
        assert.equal(readiness.installationId, owner.installationId);
        assert.equal(readiness.transactionId, owner.transactionId);
        assert.equal(readiness.manifestSHA256, record.manifestSHA256);
        assert.equal(readiness.process.pid, child.pid);
        assert.equal(readiness.finalizationAuthority, false);
        assert.equal(readiness.window.visible, true);
        // Actual separate setup must refuse a running installed application, before approval.
        process.stdout.write('PACKAGED_OFFLINE_BUSY_REFUSAL_START\n');
        const refusal = spawnSync(
            '/usr/bin/python3',
            [
                '-I',
                '-B',
                path.resolve('scripts/ci/linux-menu-packaged-install-pty.py'),
                home,
                installed,
                version,
                'busy-refuse',
            ],
            { timeout: 115000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
        );
        if (refusal.stderr) process.stderr.write(refusal.stderr);
        assert.equal(refusal.status, 0, 'Busy installed payload was not refused safely.');
        assert.match(refusal.stdout, /PACKAGED_BUSY_UNINSTALL_REFUSED_BEFORE_CONFIRMATION/);
        assert.deepEqual(await readFile(path.join(installed, SETUP_OWNER)), rawOwner);
        assert.deepEqual(await readFile(path.join(installed, INSTALLATION_MANIFEST)), rawManifest);
        assert.deepEqual(await readFile(activePath), rawJournal);
        assert.deepEqual(await readFile(menu.path), bytes);
        assert.deepEqual(
            await artifactDigest(path.join(installed, 'app/resources/app.asar')),
            installedPayload,
        );
        launchObservation = {
            loopbackOnly: true,
            sandboxRequested: true,
            actualAppFrame: true,
            actualReadiness: digest(Buffer.from(JSON.stringify(readiness))),
            busyRefusedBeforePrompt: true,
            ownerManifestJournalMenuAndPayloadUnchanged: true,
        };
    } finally {
        process.stdout.write('PACKAGED_OFFLINE_CLOSE_START\n');
        await desktop.close();
    }
    assert.equal(child.exitCode, 0);
    assert.equal(child.signalCode, null);
    assert.ok(launchObservation);
    process.stdout.write('PACKAGED_OFFLINE_LAUNCH_BUSY_REFUSAL_OBSERVED\n');
    // Observe independent process retirement before the single ordinary uninstall.
    // The product still performs its own complete activity and ownership checks.
    const retired = spawnSync(
        '/usr/bin/python3',
        ['-I', '-B', path.resolve('scripts/ci/linux-post-close-inventory.py'), installed],
        {
            timeout: 30_000,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
        },
    );
    if (retired.stdout) process.stdout.write(retired.stdout);
    if (retired.stderr) process.stderr.write(retired.stderr);
    assert.equal(
        retired.status,
        0,
        'Installed processes or inaccessible inventory remained after close.',
    );
    assert.match(retired.stdout, /PACKAGED_POST_CLOSE_INVENTORY_CLEAR/);
    const removed = spawnSync(
        '/usr/bin/python3',
        [
            '-I',
            '-B',
            path.resolve('scripts/ci/linux-menu-packaged-install-pty.py'),
            home,
            installed,
            version,
            'uninstall-current',
        ],
        { timeout: 115_000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    if (removed.stderr) process.stderr.write(removed.stderr);
    assert.equal(removed.status, 0, 'isolated packaged menu uninstall did not complete');
    assert.match(removed.stdout, /PACKAGED_MENU_UNINSTALL_EXPLICIT_CONFIRMATION_OK/);
    for (const gone of [installed, menu.path])
        await assert.rejects(lstat(gone), { code: 'ENOENT' });
    assert.equal(await readFile(other, 'utf8'), 'unrelated sentinel');
    assert.equal(await readFile(marker, 'utf8'), 'profile sentinel');
    const originalWork = maintenancePaths(installed).work,
        removal = originalWork + '-uninstall';
    const archivedJournal = await readFile(
        path.join(removal, 'original-maintenance', 'journal.json'),
    );
    assert.deepEqual(archivedJournal, rawJournal);
    assert.equal(
        JSON.parse(await readFile(path.join(removal, 'state.json'), 'utf8')).menu,
        'removed',
    );
    await assert.rejects(lstat(path.join(removal, 'menu.desktop')), { code: 'ENOENT' });
    process.stdout.write('PACKAGED_MENU_UNINSTALL_OWNED_PAYLOAD_AND_SHORTCUT_ONLY_OK\n');
    assert.deepEqual(await artifactDigest(original), originalDigest);
    const expected = {
        version,
        sourceCommit,
        sourceTree,
        runId,
        runAttempt,
        platform: 'linux',
        arch: 'x64',
        package: { name: asset, ...originalDigest },
    };
    const diagnostic = {
        schemaVersion: 1,
        kind: 'native-linux-menu-diagnostic',
        status: 'diagnostic-only',
        releaseAcceptance: false,
        ...expected,
        install: {
            archiveCopy: archive,
            envelopePayload,
            installedPayload,
            manifest: digest(rawManifest),
            owner: digest(rawOwner),
            journal: digest(rawJournal),
            shortcut: digest(bytes),
            declaredShortcut: { bytes: menu.bytes, sha256: menu.sha256 },
            explicitInstallExit: setup.status,
        },
        remove: {
            explicitRemoveExit: removed.status,
            payloadAbsent: true,
            shortcutAbsent: true,
            unrelatedBefore,
            unrelatedAfter: digest(await readFile(other)),
            profileBefore,
            profileAfter: digest(await readFile(marker)),
            archivedJournal: digest(archivedJournal),
        },
    };
    const output = Buffer.from(JSON.stringify(diagnostic) + '\n');
    const verified = parseLinuxMenuDiagnostic(output, expected);
    const evidenceRoot = path.resolve('validation', 'linux-menu-diagnostic-' + runId);
    await mkdir(path.dirname(evidenceRoot), { recursive: true });
    await mkdir(evidenceRoot, { mode: 0o700 });
    await writeFile(path.join(evidenceRoot, 'record.json'), output, { flag: 'wx', mode: 0o600 });
    console.log('LINUX_MENU_DIAGNOSTIC', JSON.stringify(verified));
    const offline = Buffer.from(
        JSON.stringify({
            kind: 'linux-offline-busy-diagnostic',
            status: 'diagnostic-only',
            releaseAcceptance: false,
            ...expected,
            menuRecordSHA256: verified.sha256,
            ...launchObservation,
            directProcessExitCode: child.exitCode,
            directProcessSignal: child.signalCode,
            independentWindowObservation: false,
            descendantRetirement: false,
            finalizationAuthority: false,
        }) + '\n',
    );
    await writeFile(path.join(evidenceRoot, 'offline-busy.json'), offline, {
        flag: 'wx',
        mode: 0o600,
    });
}
await main();
