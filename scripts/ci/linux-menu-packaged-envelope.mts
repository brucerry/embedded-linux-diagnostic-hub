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
    readlink,
    realpath,
    readdir,
    writeFile,
} from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { linuxObservationWindow, observeLinuxGzipTar } from '../lib/linux-archive-members.mjs';
import { normalizeLinuxPackagerCensus } from '../lib/linux-release-observation.mts';
import { readLinuxTarPermanentMembers } from '../lib/linux-permanent-member-modes.mjs';
import {
    maintenancePaths,
    SETUP_OWNER,
    SETUP_PAYLOAD,
} from '../../electron/installation-maintenance.ts';
import {
    INSTALLATION_MANIFEST,
    INSTALLATION_RECORD,
    MAX_INSTALLATION_FILES,
    MAX_INSTALLATION_PAYLOAD_BYTES,
    type InstallationManifest,
    validateInstallationManifest,
    validateInstallationRecord,
} from '../../shared/installation.ts';
import { prepareLinuxPermanentEnvelope } from '../lib/linux-setup-envelope.ts';
import { inspectLinuxFolderInstaller } from '../lib/linux-folder-installer-lifecycle.mjs';
import { _electron, expect } from '@playwright/test';
import { replayLinuxInstalledRuntimeProfile } from '../lib/linux-installed-runtime-profile.mjs';
import { readBoundedReceiptBytes } from '../lib/bounded-receipt-json.mjs';
import { verifyPackagedSsh } from '../verify-shipping-ssh2.cjs';
import { linuxProcIdentity } from '../../electron/linux-native-backend.ts';
import { checkedLinuxSetupReadiness } from '../../electron/linux-setup-readiness.ts';
import type {} from '../../shared/types.ts';

const digest = (bytes: Buffer) => ({
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
});
async function artifactDigest(file: string, allowEmpty = false) {
    assert.equal(await realpath(file), file);
    const fd = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
        const before = await fd.stat({ bigint: true });
        assert.ok(
            before.isFile() &&
                before.nlink === 1n &&
                before.size >= (allowEmpty ? 0n : 1n) &&
                before.size <= BigInt(MAX_INSTALLATION_PAYLOAD_BYTES),
        );
        const size = Number(before.size);
        const sha = createHash('sha256');
        let count = 0;
        const stable = (value: typeof before) => [
            value.dev,
            value.ino,
            value.size,
            value.ctimeNs,
            value.mtimeNs,
            value.uid,
            value.mode,
            value.nlink,
        ];
        for await (const bytes of createReadStream(file, {
            fd: fd.fd,
            autoClose: false,
            start: 0,
        })) {
            count += bytes.length;
            assert.ok(count <= size);
            sha.update(bytes);
        }
        assert.equal(count, size);
        assert.deepEqual(stable(await fd.stat({ bigint: true })), stable(before));
        assert.deepEqual(stable(await lstat(file, { bigint: true })), stable(before));
        return { bytes: count, sha256: sha.digest('hex') };
    } finally {
        await fd.close();
    }
}

function inventorySummary(files: { path: string; bytes: number; sha256: string }[]) {
    assert.ok(files.length <= MAX_INSTALLATION_FILES);
    let total = 0;
    const ordered = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    for (const file of ordered) {
        total += file.bytes;
        assert.ok(total <= MAX_INSTALLATION_PAYLOAD_BYTES);
    }
    return {
        files: ordered.length,
        bytes: total,
        sha256: createHash('sha256').update(JSON.stringify(ordered)).digest('hex'),
    };
}

/** Extra/missing files and links are nonpass; scratch owner and canonical paths verified. */
async function inspectInstalledCensus(root: string, manifest: InstallationManifest, uid: number) {
    const found: { path: string; bytes: number; sha256: string }[] = [];
    const files = new Map(manifest.files.map((file) => [file.path, file]));
    const metadata = new Set([INSTALLATION_RECORD, INSTALLATION_MANIFEST, SETUP_OWNER]);
    const directories = new Set<string>();
    for (const file of files.keys()) {
        for (
            let parent = path.posix.dirname(file);
            parent !== '.';
            parent = path.posix.dirname(parent)
        )
            directories.add(parent);
    }
    let visited = 0;
    const visit = async (absolute: string, relative: string) => {
        const guarded = await lstat(absolute, { bigint: true });
        assert.ok(guarded.isDirectory() && guarded.uid === BigInt(uid));
        assert.equal(await realpath(absolute), absolute);
        const names = (await readdir(absolute)).sort();
        for (const name of names) {
            visited++;
            assert.ok(visited <= maximum);
            const logical = relative ? relative + '/' + name : name;
            const entry = path.join(absolute, name);
            if (directories.delete(logical)) {
                await visit(entry, logical);
                continue;
            }
            const stat = await lstat(entry);
            assert.ok(
                stat.isFile() && stat.uid === uid && stat.nlink === 1 && !stat.isSymbolicLink(),
            );
            assert.equal(await realpath(entry), entry);
            if (metadata.delete(logical)) continue;
            const expected = files.get(logical);
            assert.ok(expected && expected.kind === 'file', 'Undeclared installed payload member.');
            const observed = await artifactDigest(entry, true);
            assert.deepEqual(observed, { bytes: expected.bytes, sha256: expected.sha256 });
            files.delete(logical);
            found.push({ path: logical, ...observed });
        }
        assert.deepEqual((await readdir(absolute)).sort(), names);
        const after = await lstat(absolute, { bigint: true });
        assert.deepEqual(
            [after.dev, after.ino, after.ctimeNs, after.mtimeNs, after.uid],
            [guarded.dev, guarded.ino, guarded.ctimeNs, guarded.mtimeNs, guarded.uid],
        );
    };
    const maximum = files.size + directories.size + metadata.size;
    // Use the immutable cap, not the distinct remaining counts as entries retire.
    assert.ok(maximum <= MAX_INSTALLATION_FILES * 8 + 3);
    await visit(root, '');
    assert.equal(
        files.size + directories.size + metadata.size,
        0,
        'Missing known installed members.',
    );
    return inventorySummary(found);
}

async function mainCase(
    root: string,
    expected: {
        version: string;
        sourceCommit: string;
        sourceTree: string;
        runId: string;
        runAttempt: string;
        lane: string;
        artifacts: { name: string; bytes: number; sha256: string }[];
    },
    name: 'install' | 'busy-refusal' | 'repair' | 'remove',
    observation: unknown,
) {
    const caseId = 'linux-folder:' + name;
    const { artifacts, ...context } = expected;
    const verdict = inspectLinuxFolderInstaller(observation, { id: caseId }, expected);
    const bytes = Buffer.from(
        JSON.stringify({
            schemaVersion: 1,
            kind: 'installer-case-observation',
            ...context,
            caseId,
            package: artifacts[0],
            observation,
        }) + '\n',
    );
    assert.ok(bytes.length > 0 && bytes.length <= 128 * 1024);
    await writeFile(path.join(root, 'cases', 'linux-folder', name + '.json'), bytes, {
        flag: 'wx',
        mode: 0o600,
    });
    console.log(
        'LINUX_FOLDER_INSTALLER_CASE_DIAGNOSTIC',
        JSON.stringify({
            caseId,
            verdict,
            ...digest(bytes),
            releaseAcceptance: false,
        }),
    );
}

async function installedProcessIdentity(pid: number | undefined, uid: number, installed: string) {
    assert.ok(Number.isSafeInteger(pid) && pid! > 0);
    const dir = '/proc/' + pid;
    const before = await lstat(dir, { bigint: true });
    assert.ok(before.isDirectory() && before.uid === BigInt(uid));
    const first = linuxProcIdentity(await readFile(dir + '/stat', 'utf8'), pid!);
    assert.ok(!['Z', 'X', 'x'].includes(first.state));
    assert.equal(await readlink(dir + '/exe'), path.join(installed, 'app/diagnostic-hub'));
    const second = linuxProcIdentity(await readFile(dir + '/stat', 'utf8'), pid!);
    const after = await lstat(dir, { bigint: true });
    assert.deepEqual([after.dev, after.ino, after.uid], [before.dev, before.ino, before.uid]);
    assert.ok(!['Z', 'X', 'x'].includes(second.state));
    assert.equal(second.startTicks, first.startTicks);
    return { pid: pid!, uid, startTicks: first.startTicks, ownedExecutable: true };
}

/** One fresh disposable hosted fixture; never publishes or marks release acceptance. */
async function main() {
    process.stdout.write('PACKAGED_OFFLINE_ENVELOPE_ENTRY\n');
    const mode = process.argv[2];
    assert.ok(
        (mode === undefined && process.argv.length === 2) ||
            (process.argv.length === 3 &&
                (mode === '--repair-only' ||
                    mode === '--same-run-lifecycle' ||
                    mode === '--same-run-repair' ||
                    mode === '--distinct-update-only')),
    );
    const runtimeReplay = process.env.HUB_LINUX_RUNTIME_REPLAY === '1';
    if (runtimeReplay) {
        assert.equal(mode, undefined);
        assert.equal(process.env.GITHUB_REF, 'refs/heads/ci/v060-linux-installed-runtime-20261223');
    }
    const repairOnly = mode === '--repair-only' || mode === '--same-run-repair';
    const updateOnly = mode === '--distinct-update-only';
    const batchRole =
        mode === '--same-run-lifecycle'
            ? '-lifecycle'
            : mode === '--same-run-repair'
              ? '-repair'
              : updateOnly
                ? '-distinct-update'
                : '';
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
    const stockVersion = JSON.parse(await readFile('package.json', 'utf8')).version;
    const version = updateOnly ? '0.5.99' : stockVersion;
    if (updateOnly) assert.equal(stockVersion, '0.6.0');
    const home = await mkdtemp(path.join(await realpath(homedir()), '.hub-package-'));
    await chmod(home, 0o700);
    const asset = 'Diagnostic-Hub-linux-x64.tar.gz';
    const imageAsset = 'Diagnostic-Hub-linux-x64.AppImage';
    const selectAssets = async () => Promise.all([imageAsset, asset].map(async name => {
        const file=path.resolve('release',name), stat=await lstat(file);
        assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.uid===uid && stat.nlink===1 &&
            stat.size>0 && stat.size<=2*1024**3);
        return {name,...await artifactDigest(file)};
    }));
    const selectedAssets = runtimeReplay ? await selectAssets() : null;
    async function prepareInput(original: string, version: string, label: 'initial' | 'successor') {
        const archiveDirectory = path.join(home, label + '-package-input');
        await mkdir(archiveDirectory, { mode: 0o700 });
        assert.equal(await realpath(archiveDirectory), archiveDirectory);
        const archivePath = path.join(archiveDirectory, asset);
        assert.equal(path.basename(original), asset);
        assert.equal(await realpath(original), original);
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
        assert.equal(await realpath(archivePath), archivePath);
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
            // Integral monotonic milliseconds keep the strict 120s bound exact.
            const start = Math.floor(performance.now());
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
        const unpacked = path.join(home, label + '-archive');
        await mkdir(unpacked, { mode: 0o700 });
        const outputRoot = path.join(home, label === 'successor' ? 'update-envelope' : 'envelope');
        const prepared: { descriptor?: { bytes: number; sha256: string } } = {};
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
                    inventorySHA256: createHash('sha256')
                        .update(JSON.stringify(files))
                        .digest('hex'),
                });
                assert.equal(result.status, 'prepared-install-envelope');
                assert.ok(
                    'descriptorBytes' in result &&
                        'descriptorSHA256' in result &&
                        typeof result.descriptorBytes === 'number' &&
                        typeof result.descriptorSHA256 === 'string',
                );
                prepared.descriptor = {
                    bytes: result.descriptorBytes,
                    sha256: result.descriptorSHA256,
                };
                const installedEntry = path.join(
                    outputRoot,
                    'app/resources/linux-setup-install.cjs',
                );
                assert.deepEqual(
                    await readFile(installedEntry),
                    await readFile(path.join(sourceRoot, 'resources/linux-setup-install.cjs')),
                );
            },
        });
        process.stdout.write('PACKAGED_PERMANENT_ENVELOPE_MATCHED_ORIGINAL\n');
        return { outputRoot, prepared, archive, originalDigest };
    }
    const original = path.resolve(updateOnly ? 'release-predecessor' : 'release', asset);
    const { outputRoot, prepared, archive, originalDigest } = await prepareInput(
        original,
        version,
        'initial',
    );
    if (runtimeReplay) assert.deepEqual(selectedAssets!.find(x=>x.name===asset),{name:asset,...originalDigest});
    // Explicit runner-only fresh scratch profile. Precreate XDG applications;
    // first-use discovery and automatic launch are separate checks.
    await mkdir(path.join(home, 'config'), { mode: 0o700 });
    await mkdir(path.join(home, 'data', 'applications'), { recursive: true, mode: 0o700 });
    const installed = path.join(home, 'installed');
    await assert.rejects(lstat(installed), { code: 'ENOENT' });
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
    const rawRecord = await readFile(path.join(installed, INSTALLATION_RECORD));
    const record = validateInstallationRecord(JSON.parse(rawRecord.toString('utf8')));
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

    assert.ok(prepared.descriptor);
    const rawDescriptor = await readFile(path.join(outputRoot, SETUP_PAYLOAD));
    assert.deepEqual(digest(rawDescriptor), prepared.descriptor);
    const normalized = validateInstallationManifest(JSON.parse(rawDescriptor.toString('utf8')));
    assert.deepEqual(
        manifest,
        normalized,
        'Installed manifest differs from archive-derived envelope.',
    );
    const knownInventory = inventorySummary(
        normalized.files.map((file) => {
            assert.equal(file.kind, 'file');
            return { path: file.path, bytes: file.bytes, sha256: file.sha256 };
        }),
    );
    const installedInventory = await inspectInstalledCensus(installed, manifest, uid);
    assert.deepEqual(installedInventory, knownInventory);
    const archiveInput = { name: asset, ...archive };
    const lineage = {
        manifest: digest(rawManifest),
        envelopeDescriptor: digest(rawDescriptor),
        normalizedEnvelopeManifest: digest(Buffer.from(JSON.stringify(normalized))),
        record: digest(rawRecord),
        owner: digest(rawOwner),
        journal: digest(rawJournal),
        menu: digest(bytes),
        inventory: knownInventory,
    };
    const expected = {
        version,
        sourceCommit,
        sourceTree,
        runId,
        runAttempt,
        lane: 'linux-x64',
        artifacts: [{ name: asset, ...originalDigest }],
    };
    const evidenceRoot = path.resolve(
        'validation',
        'linux-folder-witness-' + runId + '-' + runAttempt + batchRole,
    );
    await mkdir(path.dirname(evidenceRoot), { recursive: true });
    await mkdir(evidenceRoot, { mode: 0o700 });
    await mkdir(path.join(evidenceRoot, 'cases', 'linux-folder'), { recursive: true, mode: 0o700 });
    if (!updateOnly)
        await mainCase(evidenceRoot, expected, 'install', {
            kind: 'linux-native-folder-install/v1',
            archiveInput,
            lineage,
            effect: {
                exitCode: setup.status,
                signal: setup.signal,
                explicitConfirmation: true,
                initialTargetAbsent: true,
                phase: journal.phase,
                declaredMenu: { bytes: menu.bytes, sha256: menu.sha256 },
                installedInventory,
            },
        });
    process.stdout.write('PACKAGED_ACTIVE_INSTALL_JOURNAL_MATCHED_NOT_FINALIZED\n');
    const other = path.join(menuDir, 'unrelated.desktop');
    await writeFile(other, 'unrelated sentinel', { flag: 'wx', mode: 0o644 });
    const profile = path.join(home, 'config', 'DiagnosticHub', 'profiles', owner.installationId);
    await mkdir(profile, { recursive: true, mode: 0o700 });
    const marker = path.join(profile, 'keep');
    await writeFile(marker, 'profile sentinel', { flag: 'wx', mode: 0o600 });
    const unrelatedBefore = digest(await readFile(other));
    const profileBefore = digest(await readFile(marker));
    if (updateOnly) {
        const choice = path.resolve('release', asset);
        const next = await prepareInput(choice, stockVersion, 'successor');
        assert.notDeepEqual(next.archive, archive);
        assert.ok(next.prepared.descriptor);
        const descriptor = await readFile(path.join(next.outputRoot, SETUP_PAYLOAD));
        assert.deepEqual(digest(descriptor), next.prepared.descriptor);
        const successor = validateInstallationManifest(JSON.parse(descriptor.toString('utf8')));
        assert.equal(successor.version, stockVersion);
        assert.equal(successor.sourceCommit, sourceCommit);
        const targetRoot = async (root: string) => {
            const row = await lstat(root, { bigint: true });
            assert.ok(
                row.isDirectory() && row.uid === BigInt(uid) && (row.mode & 0o7777n) === 0o700n,
            );
            return [String(row.dev), String(row.ino)];
        };
        const originalRoot = await targetRoot(installed);
        const result = spawnSync(
            '/usr/bin/python3',
            [
                '-I',
                '-B',
                path.resolve('scripts/ci/linux-menu-packaged-install-pty.py'),
                home,
                installed,
                stockVersion,
                'update',
                version,
            ],
            { timeout: 115000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
        );
        if (result.stderr) process.stderr.write(result.stderr);
        assert.equal(result.status, 0);
        assert.equal(result.signal, null);
        assert.match(result.stdout, /^PACKAGED_UPDATE_STATUS exit=0 submitted=1$/m);
        const newManifestRaw = await readFile(path.join(installed, INSTALLATION_MANIFEST));
        const newManifest = validateInstallationManifest(
            JSON.parse(newManifestRaw.toString('utf8')),
        );
        assert.deepEqual(newManifest, successor);
        const nextInventory = inventorySummary(
            successor.files.map((file) => {
                assert.equal(file.kind, 'file');
                return { path: file.path, bytes: file.bytes, sha256: file.sha256 };
            }),
        );
        assert.deepEqual(await inspectInstalledCensus(installed, newManifest, uid), nextInventory);
        const newOwner = JSON.parse(await readFile(path.join(installed, SETUP_OWNER), 'utf8'));
        const newRecord = validateInstallationRecord(
            JSON.parse(await readFile(path.join(installed, INSTALLATION_RECORD), 'utf8')),
        );
        const newJournal = JSON.parse(await readFile(activePath, 'utf8'));
        assert.equal(newRecord.installationId, record.installationId);
        assert.equal(newRecord.manifestSHA256, digest(newManifestRaw).sha256);
        assert.equal(newOwner.root, installed);
        assert.equal(newOwner.installationId, owner.installationId);
        assert.match(newOwner.transactionId, /^[a-f0-9-]{36}$/);
        assert.notEqual(newOwner.transactionId, owner.transactionId);
        assert.deepEqual(newOwner.options, owner.options);
        assert.equal(newOwner.integrations.length, 1);
        assert.equal(newOwner.integrations[0].path, menu.path);
        assert.equal(newOwner.integrations[0].installationId, owner.installationId);
        assert.equal(newJournal.transactionId, newOwner.transactionId);
        assert.equal(newJournal.installationId, owner.installationId);
        assert.equal(newJournal.root, installed);
        assert.equal(newJournal.profile, profile);
        assert.equal(newJournal.phase, 'candidate-active');
        assert.equal(
            newJournal.candidateSHA256,
            digest(Buffer.from(JSON.stringify(successor))).sha256,
        );
        assert.equal(newJournal.previousSHA256, journal.candidateSHA256);
        assert.notEqual(newJournal.previousSHA256, newJournal.candidateSHA256);
        assert.equal(newJournal.menu.phase, 'applied');
        assert.deepEqual(newJournal.menu.after, newOwner.integrations[0]);
        const menuAfter = await artifactDigest(menu.path);
        assert.deepEqual(menuAfter, {
            bytes: newJournal.menu.after.bytes,
            sha256: newJournal.menu.after.sha256,
        });
        const work = maintenancePaths(installed).work;
        const prior = path.join(work, 'previous-' + newOwner.transactionId);
        assert.deepEqual(await targetRoot(prior), originalRoot);
        assert.notDeepEqual(await targetRoot(installed), originalRoot);
        assert.deepEqual(await inspectInstalledCensus(prior, manifest, uid), installedInventory);
        for (const [file, old] of [
            [SETUP_OWNER, rawOwner],
            [INSTALLATION_RECORD, rawRecord],
            [INSTALLATION_MANIFEST, rawManifest],
        ] as const)
            assert.deepEqual(await artifactDigest(path.join(prior, file)), digest(old));
        assert.deepEqual(
            await artifactDigest(path.join(work, 'completed-journal.json')),
            digest(rawJournal),
        );
        assert.deepEqual(await artifactDigest(marker), profileBefore);
        assert.deepEqual(await artifactDigest(other), unrelatedBefore);
        assert.deepEqual(await artifactDigest(original), originalDigest);
        assert.deepEqual(await artifactDigest(choice), next.originalDigest);
        const build = await readFile(path.resolve('release-predecessor', 'synthetic-build.json'));
        const provenance = JSON.parse(build.toString('utf8'));
        assert.equal(provenance.kind, 'synthetic-managed-predecessor');
        assert.equal(provenance.sourceCommit, sourceCommit);
        assert.equal(provenance.sourceTree, sourceTree);
        assert.equal(provenance.version, version);
        assert.deepEqual(provenance.artifact, archiveInput);
        await writeFile(
            path.join(evidenceRoot, 'linux-folder-distinct-version-diagnostic.json'),
            JSON.stringify({
                schemaVersion: 1,
                kind: 'linux-folder-synthetic-predecessor-distinct-update-diagnostic',
                sourceCommit,
                sourceTree,
                runId,
                runAttempt,
                releaseAcceptance: false,
                predecessor: {
                    ...provenance,
                    descriptor: prepared.descriptor,
                    manifest: lineage.manifest,
                    inventory: installedInventory,
                },
                successor: {
                    version: stockVersion,
                    artifact: { name: asset, ...next.archive },
                    descriptor: next.prepared.descriptor,
                    manifest: digest(newManifestRaw),
                    inventory: nextInventory,
                },
                installOwnerRetained: true,
                previousOwnedRootRetained: true,
                exactPredecessorJournalArchived: true,
                profileSentinelUnchanged: true,
                ownedMenuObserved: true,
                externalMenuSentinelUnchanged: true,
                exitCode: result.status,
                signal: result.signal,
                phase: newJournal.phase,
                finalized: false,
                applicationLaunched: false,
                publicV052UpgradeVerified: false,
            }) + '\n',
            { flag: 'wx', mode: 0o600 },
        );
        process.stdout.write('PACKAGED_DISTINCT_SYNTHETIC_PREDECESSOR_UPDATE_OBSERVED\n');
        return;
    }
    if (repairOnly) {
        // The native product admits a verified pristine predecessor, not damaged bytes.
        const work = maintenancePaths(installed).work;
        assert.equal(journal.previousSHA256, null);
        async function rootIdentity(root: string) {
            const row = await lstat(root, { bigint: true });
            assert.ok(
                row.isDirectory() && row.uid === BigInt(uid) && (row.mode & 0o7777n) === 0o700n,
            );
            return {
                device: BigInt.asUintN(64, row.dev).toString(),
                inode: BigInt.asUintN(64, row.ino).toString(),
            };
        }
        const beforeRoot = await rootIdentity(installed);
        const repair = spawnSync(
            '/usr/bin/python3',
            [
                '-I',
                '-B',
                path.resolve('scripts/ci/linux-menu-packaged-install-pty.py'),
                home,
                installed,
                version,
                'repair',
            ],
            { timeout: 115000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
        );
        if (repair.stderr) process.stderr.write(repair.stderr);
        assert.equal(repair.status, 0);
        assert.equal(repair.signal, null);
        assert.match(repair.stdout, /^PACKAGED_REPAIR_STATUS exit=0 submitted=1$/m);
        const newRawManifest = await readFile(path.join(installed, INSTALLATION_MANIFEST));
        const newManifest = validateInstallationManifest(
            JSON.parse(newRawManifest.toString('utf8')),
        );
        assert.deepEqual(newRawManifest, rawManifest);
        const newJournal = JSON.parse(await readFile(activePath, 'utf8'));
        const newOwner = JSON.parse(await readFile(path.join(installed, SETUP_OWNER), 'utf8'));
        const newRecord = validateInstallationRecord(
            JSON.parse(await readFile(path.join(installed, INSTALLATION_RECORD), 'utf8')),
        );
        assert.deepEqual(newRecord, record);
        assert.equal(newOwner.transactionId, newJournal.transactionId);
        assert.match(newOwner.transactionId, /^[a-f0-9-]{36}$/);
        assert.notEqual(newOwner.transactionId, owner.transactionId);
        assert.deepEqual({ ...newOwner, transactionId: owner.transactionId }, owner);
        assert.equal(newJournal.root, installed);
        assert.equal(newJournal.installationId, owner.installationId);
        assert.equal(newJournal.profile, profile);
        assert.equal(newJournal.phase, 'candidate-active');
        assert.equal(newJournal.candidateSHA256, journal.candidateSHA256);
        assert.equal(newJournal.previousSHA256, journal.candidateSHA256);
        assert.equal(newJournal.menu.phase, 'applied');
        assert.deepEqual(newJournal.menu.after, menu);
        const retained = path.join(work, 'previous-' + newOwner.transactionId);
        const retainedRoot = await rootIdentity(retained);
        const repairedRoot = await rootIdentity(installed);
        assert.deepEqual(retainedRoot, beforeRoot);
        assert.notDeepEqual(repairedRoot, beforeRoot);
        for (const [file, original] of [
            [SETUP_OWNER, rawOwner],
            [INSTALLATION_RECORD, rawRecord],
            [INSTALLATION_MANIFEST, rawManifest],
        ] as const)
            assert.deepEqual(await artifactDigest(path.join(retained, file)), digest(original));
        const archivedJournal = await artifactDigest(path.join(work, 'completed-journal.json'));
        assert.deepEqual(archivedJournal, digest(rawJournal));
        const repairedInventory = await inspectInstalledCensus(installed, newManifest, uid);
        const retainedInventory = await inspectInstalledCensus(retained, manifest, uid);
        assert.deepEqual(repairedInventory, knownInventory);
        assert.deepEqual(retainedInventory, knownInventory);
        assert.deepEqual(await artifactDigest(menu.path), lineage.menu);
        assert.deepEqual(await artifactDigest(original), originalDigest);
        await mainCase(evidenceRoot, expected, 'repair', {
            kind: 'linux-native-folder-pristine-repair/v1',
            archiveInput,
            lineage,
            effect: {
                exitCode: repair.status,
                signal: repair.signal,
                explicitConfirmation: true,
                scope: 'pristine-same-version-replacement',
                installedVersion: manifest.version,
                replacementVersion: newManifest.version,
                beforeRoot,
                retainedRoot,
                repairedRoot,
                repairedInventory,
                retainedInventory,
                activeManifest: digest(newRawManifest),
                activeRecord: await artifactDigest(path.join(installed, INSTALLATION_RECORD)),
                activeOwner: await artifactDigest(path.join(installed, SETUP_OWNER)),
                activeJournal: await artifactDigest(activePath),
                activeMenu: await artifactDigest(menu.path),
                archivedJournal,
                priorManifestSHA256: newJournal.previousSHA256,
                actualManifestSHA256: newJournal.candidateSHA256,
                journalPhase: newJournal.phase,
                unrelatedBefore,
                unrelatedAfter: await artifactDigest(other),
                profileSentinelBefore: profileBefore,
                profileSentinelAfter: await artifactDigest(marker),
            },
        });
        return; // Distinct fixture: no damage, cleanup, Finalize, or app launch is claimed.
    }
    // The archive-derived descriptor and actual installed manifest already matched.
    const runtimePaths=['app/AppRun','app/diagnostic-hub','app/resources/app.asar'];
    const expectedMembers = runtimeReplay ? runtimePaths.map(relative=>{
        const rows=normalized.files.filter(f=>f.path===relative);
        assert.equal(rows.length,1);
        const f=rows[0];assert.equal(f.kind,'file');assert.ok(f.bytes>0 && f.bytes<=512*1024**2);
        return {path:relative,bytes:f.bytes,sha256:f.sha256};
    }) : null;
    const runtimeFileIdentity = async () => Promise.all(runtimePaths.map(async relative=>{
        const file=path.join(installed,relative);
        const before=await lstat(file,{bigint:true});
        assert.ok(before.isFile() && !before.isSymbolicLink() && before.uid===BigInt(uid) &&
            before.nlink===1n && before.size>0n && before.size<=512n*1024n**2n);
        if(relative==='app/AppRun')assert.ok(before.size<=1024n*1024n);
        const measured=await artifactDigest(file);
        const after=await lstat(file,{bigint:true});
        const stable=(x:typeof before)=>[x.dev,x.ino,x.mode,x.uid,x.nlink,x.size,x.mtimeNs,x.ctimeNs];
        assert.deepEqual(stable(after),stable(before));
        return {pin:{path:relative,...measured},identity:stable(before)};
    }));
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
    let busy: Record<string, unknown> | undefined;
    let runtimeProfile: Record<string, unknown> | undefined;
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
        const applicationProcessBefore = await installedProcessIdentity(child.pid, uid, installed);
        if(runtimeReplay) process.stdout.write('HUB_LINUX_RUNTIME_PHASE live-before\n');
        const liveBefore=runtimeReplay ? await runtimeFileIdentity() : null;
        let runtime: Record<string, unknown> | undefined;
        if (runtimeReplay) {
            assert.deepEqual(liveBefore!.map(x=>x.pin),expectedMembers);
            const actual=await desktop.evaluate(({app})=>{
                const module=process.getBuiltinModule('node:module');
                if(!module)throw Error('Node module observer unavailable.');
                const asar=app.getAppPath(),target=asar+'/node_modules/ssh2/lib/index.js';
                const req=module.createRequire(asar+'/package.json');
                const found=req.resolve('ssh2'), entry=req.cache[found];
                return {platform:process.platform,arch:process.arch,version:app.getVersion(),
                    packaged:app.isPackaged,executable:process.execPath,asar,
                    electron:process.versions.electron,chrome:process.versions.chrome,node:process.versions.node,
                    ssh2Entry:found===target && entry?.filename===target && entry.loaded?'node_modules/ssh2/lib/index.js':null,
                    optionalSshCacheAbsent:!Object.keys(req.cache).some(k=>k.includes('/node_modules/cpu-features/') ||
                        (k.includes('/node_modules/ssh2/')&&k.endsWith('.node')))};
            });
            const {executable,asar,...reported}=actual;
            assert.equal(executable,path.join(installed,'app/diagnostic-hub'));
            assert.equal(asar,path.join(installed,'app/resources/app.asar'));
            assert.equal(await realpath(executable),executable);assert.equal(await realpath(asar),asar);
            verifyPackagedSsh(asar);
            process.stdout.write('HUB_LINUX_RUNTIME_PHASE live-loader\n');
            runtime={...reported,executableMatched:true,asarMatched:true,packedSshPinsVerified:true};
        }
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
        assert.equal(refusal.signal, null);
        const status = /^PACKAGED_BUSY_STATUS exit=(78) submitted=(0)$/m.exec(refusal.stdout);
        assert.ok(status, 'Missing actual busy-refusal PTY status.');
        assert.match(refusal.stdout, /^PACKAGED_BUSY_UNINSTALL_REFUSED_BEFORE_CONFIRMATION$/m);
        const applicationProcessAfter = await installedProcessIdentity(child.pid, uid, installed);
        assert.deepEqual(applicationProcessAfter, applicationProcessBefore);
        if (runtimeReplay) {
            process.stdout.write('HUB_LINUX_RUNTIME_PHASE live-after\n');
            const liveAfter=await runtimeFileIdentity();
            assert.deepEqual(liveAfter,liveBefore);
            assert.deepEqual(await installedProcessIdentity(child.pid,uid,installed),applicationProcessBefore);
            runtimeProfile={schemaVersion:1,kind:'linux-installed-runtime-profile',scope:'tar.gz-installed',
                version,sourceCommit,sourceTree,runId,runAttempt,assets:selectedAssets,
                before:liveBefore!.map(x=>x.pin),after:liveAfter.map(x=>x.pin),runtime,
                processBefore:applicationProcessBefore,processAfter:applicationProcessAfter};
        }
        const protectedAfter = {
            owner: await artifactDigest(path.join(installed, SETUP_OWNER)),
            manifest: await artifactDigest(path.join(installed, INSTALLATION_MANIFEST)),
            record: await artifactDigest(path.join(installed, INSTALLATION_RECORD)),
            journal: await artifactDigest(activePath),
            menu: await artifactDigest(menu.path),
        };
        const installedInventoryAfter = await inspectInstalledCensus(installed, manifest, uid);
        assert.deepEqual(installedInventoryAfter, installedInventory);
        assert.deepEqual(
            await artifactDigest(path.join(installed, 'app/resources/app.asar')),
            installedPayload,
        );
        busy = {
            exitCode: refusal.status,
            signal: refusal.signal,
            installerExitCode: Number(status[1]),
            confirmationSubmitted: status[2] !== '0',
            applicationProcessBefore,
            applicationProcessAfter,
            installedInventoryAfter,
            protectedAfter,
            unrelatedBefore,
            unrelatedAfter: await artifactDigest(other),
            profileSentinelBefore: profileBefore,
            profileSentinelAfter: await artifactDigest(marker),
        };
    } finally {
        process.stdout.write('PACKAGED_OFFLINE_CLOSE_START\n');
        await desktop.close();
    }
    assert.equal(child.exitCode, 0);
    assert.equal(child.signalCode, null);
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
    assert.equal(retired.signal, null);
    assert.match(retired.stdout, /^PACKAGED_POST_CLOSE_INVENTORY_CLEAR$/m);
    if (runtimeReplay) {
        process.stdout.write('HUB_LINUX_RUNTIME_PHASE retired-replay\n');
        assert.ok(runtimeProfile && expectedMembers && selectedAssets);
        const p={...runtimeProfile,normalClose:{exitCode:child.exitCode,signal:child.signalCode},postCloseInstalledInventoryClear:true};
        const f=path.join(evidenceRoot,'linux-installed-runtime-profile.json');
        const raw=Buffer.from(JSON.stringify(p)+'\n');
        assert.ok(raw.length<=128*1024);
        await writeFile(f,raw,{flag:'wx',mode:0o600});
        const reread=await readBoundedReceiptBytes(f,128*1024);
        assert.deepEqual(reread,raw);
        const result=replayLinuxInstalledRuntimeProfile(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(reread)),
            {version,sourceCommit,sourceTree,runId,runAttempt,assets:selectedAssets,members:expectedMembers});
        assert.equal(result.releaseAcceptance,false);
        assert.equal(result.appImageRuntimeObserved,false);
        assert.deepEqual(await selectAssets(),selectedAssets);
        process.stdout.write('HUB_LINUX_INSTALLED_RUNTIME_CORRELATED releaseAcceptance=false\n');
    }
    assert.ok(busy);
    await mainCase(evidenceRoot, expected, 'busy-refusal', {
        kind: 'linux-native-folder-busy-refusal/v1',
        archiveInput,
        lineage,
        effect: {
            ...busy,
            applicationClose: { exitCode: child.exitCode, signal: child.signalCode },
            postCloseInventoryClear: true,
        },
    });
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
    if (runtimeReplay) assert.deepEqual(await selectAssets(),selectedAssets);
    await mainCase(evidenceRoot, expected, 'remove', {
        kind: 'linux-native-folder-remove/v1',
        archiveInput,
        lineage,
        effect: {
            exitCode: removed.status,
            signal: removed.signal,
            explicitConfirmation: true,
            payloadAbsent: true,
            shortcutAbsent: true,
            retainedMenuAbsent: true,
            unrelatedBefore,
            unrelatedAfter: digest(await readFile(other)),
            profileSentinelBefore: profileBefore,
            profileSentinelAfter: digest(await readFile(marker)),
            archivedJournal: digest(archivedJournal),
        },
    });
}
await main();
