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
import {
    inspectLinuxFolderInstaller,
    LINUX_FOLDER_CASES,
} from '../lib/linux-folder-installer-lifecycle.mjs';
import { readBoundedReceiptBytes } from '../lib/bounded-receipt-json.mjs';
import {
    linuxFolderUpdateEvidenceReference,
    readLinuxFolderUpdateEvidence,
} from '../lib/linux-folder-update-evidence.mjs';
import { _electron, expect } from '@playwright/test';
import { linuxProcIdentity } from '../../electron/linux-native-backend.ts';
import { checkedLinuxSetupReadiness } from '../../electron/linux-setup-readiness.ts';
import { UpdateReports } from '../../electron/update-reports.ts';
import { parseReport } from '../../shared/report.ts';
import { demoSnapshot } from '../../tests/fixtures/snapshots.ts';
import type {} from '../../shared/types.ts';

const digest = (bytes: Buffer) => ({
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
});
const frozenCommit = '4b59749e3c3e3dc504ebdf0271349509853bd640';
const frozenTree = 'c05f124007c5668bbc13ff59b92d1cb022c6c96e';
const folderTar = 'Diagnostic-Hub-linux-x64.tar.gz';

async function selectedFolderPreservationInput(expectedDigest: string) {
    assert.match(expectedDigest, /^[a-f0-9]{64}$/);
    const release = path.resolve('release');
    assert.equal(await realpath(release), release);
    const bytes = await readBoundedReceiptBytes(
        path.join(release, 'linux-folder-preservation-input.json'),
        65536,
    );
    assert.equal(digest(bytes).sha256, expectedDigest);
    const binding = JSON.parse(bytes.toString('utf8'));
    assert.equal(binding.schemaVersion, 1);
    assert.equal(binding.sourceCommit, frozenCommit);
    assert.equal(binding.sourceTree, frozenTree);
    assert.equal(binding.runAttempt, '1');
    if (binding.kind === 'same-run-linux-folder-actions-input') {
        assert.match(binding.jobId, /^[1-9][0-9]*$/);
        assert.equal(binding.runId, process.env.GITHUB_RUN_ID);
        assert.equal(binding.runAttempt, process.env.GITHUB_RUN_ATTEMPT);
        assert.equal(binding.workflowSHA, process.env.GITHUB_SHA);
    } else {
        assert.equal(binding.kind, 'frozen-linux-folder-actions-input');
        assert.equal(binding.runId, '52780691931');
        assert.equal(binding.jobId, '163368531740');
        assert.equal(binding.workflowSHA, '0838cead6b5b7d475f02dc41e3e8f7abb0ae09ed');
    }
    assert.ok(Number.isSafeInteger(binding.githubArtifact.id) && binding.githubArtifact.id > 0);
    assert.match(binding.githubArtifact.sha256, /^[a-f0-9]{64}$/);
    const current = { name: folderTar, ...(await artifactDigest(path.join(release, folderTar))) };
    assert.deepEqual(binding.package, current);
    for (const [name, maximum, sha256] of [
        ['linux-build-info.json', 65536, binding.buildInfoSHA256],
        [folderTar + '.sha256', 256, binding.checksumSHA256],
    ] as const) {
        const actual = await readBoundedReceiptBytes(path.join(release, name), maximum);
        assert.equal(digest(actual).sha256, sha256);
    }
    return { binding, bytes };
}

async function seedProfileFiles(profile: string) {
    assert.equal(await realpath(profile), profile);
    const knownHosts = path.join(profile, 'known-hosts.json');
    await writeFile(
        knownHosts,
        JSON.stringify({ 'example.invalid:22': 'SHA256:' + 'A'.repeat(43) }),
        {
            flag: 'wx',
            mode: 0o600,
        },
    );
    const reports = path.join(profile, 'update-reports');
    const backup = await new UpdateReports(reports).save('preserve', demoSnapshot());
    assert.ok(backup);
    const updateReport = path.join(reports, 'report-' + backup.id + '.json');
    return async () => {
        assert.equal(await realpath(knownHosts), knownHosts);
        assert.equal(await realpath(updateReport), updateReport);
        const trust = await readBoundedReceiptBytes(knownHosts, 8192);
        const report = await readBoundedReceiptBytes(updateReport, 4 * 1024 ** 2);
        parseReport(report.toString('utf8'));
        return { knownHosts: digest(trust), updateReport: digest(report) };
    };
}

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
    name:
        | 'install'
        | 'offline-launch'
        | 'busy-refusal'
        | 'repair'
        | 'update-distinct-version'
        | 'interrupted-recovery'
        | 'profile-report-preservation'
        | 'owned-integrations'
        | 'remove',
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
                    mode === '--same-run-recovery' ||
                    mode === '--distinct-update-only')),
    );
    const repairOnly = mode === '--repair-only' || mode === '--same-run-repair';
    const recoveryOnly = mode === '--same-run-recovery';
    const updateOnly = mode === '--distinct-update-only';
    const batchRole =
        mode === '--same-run-lifecycle'
            ? '-lifecycle'
            : mode === '--same-run-repair'
              ? '-repair'
              : recoveryOnly
                ? '-recovery'
                : updateOnly
                  ? '-distinct-update'
                  : '';
    assert.equal(process.platform, 'linux');
    assert.equal(process.arch, 'x64');
    const uid = process.getuid!();
    assert.ok(uid > 0 && uid === process.geteuid!());
    const observerCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    assert.match(observerCommit, /^[a-f0-9]{40}$/);
    assert.equal(observerCommit, process.env.GITHUB_SHA);
    const observerTree = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], {
        encoding: 'utf8',
    }).trim();
    const preservationDigest = process.env.HUB_FOLDER_PRESERVATION_INPUT_SHA256;
    assert.ok(preservationDigest === undefined || repairOnly || updateOnly);
    const preservation =
        preservationDigest === undefined
            ? undefined
            : await selectedFolderPreservationInput(preservationDigest);
    // The selected Actions upload binds the package source separately from the observer checkout.
    const sourceCommit = preservation?.binding.sourceCommit ?? observerCommit;
    const sourceTree = preservation?.binding.sourceTree ?? observerTree;
    const runId = process.env.GITHUB_RUN_ID!,
        runAttempt = process.env.GITHUB_RUN_ATTEMPT!;
    assert.match(runId, /^[1-9][0-9]*$/);
    assert.equal(runAttempt, '1');
    const stockVersion = JSON.parse(await readFile('package.json', 'utf8')).version;
    const version = updateOnly ? '0.5.99' : stockVersion;
    if (updateOnly) assert.equal(stockVersion, '0.6.0');
    const home = await mkdtemp(path.join(await realpath(homedir()), '.hub-package-'));
    await chmod(home, 0o700);
    const asset = folderTar;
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
    // Explicit runner-only fresh scratch profile. Precreate XDG applications;
    // first-use discovery and automatic launch are separate checks.
    await mkdir(path.join(home, 'config'), { mode: 0o700 });
    const menuDir = path.join(home, 'data', 'applications');
    await mkdir(menuDir, { recursive: true, mode: 0o700 });
    const other = path.join(menuDir, 'unrelated.desktop');
    await writeFile(other, 'unrelated sentinel', { flag: 'wx', mode: 0o644 });
    const unrelatedBefore = await artifactDigest(other);
    const beforeMenuNames = (await readdir(menuDir)).sort();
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
    assert.equal(path.dirname(menu.path), menuDir);
    assert.equal(menu.installationId, owner.installationId);
    const menuFile = await lstat(menu.path);
    assert.ok(menuFile.isFile() && menuFile.nlink === 1 && menuFile.uid === uid);
    const bytes = await readFile(menu.path);
    assert.equal(bytes.length, menu.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), menu.sha256);
    const installedMenuNames = (await readdir(menuDir)).sort();
    assert.deepEqual(installedMenuNames, [...beforeMenuNames, path.basename(menu.path)].sort());
    assert.deepEqual(await artifactDigest(other), unrelatedBefore);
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
    const profile = path.join(home, 'config', 'DiagnosticHub', 'profiles', owner.installationId);
    await mkdir(profile, { recursive: true, mode: 0o700 });
    const marker = path.join(profile, 'keep');
    await writeFile(marker, 'profile sentinel', { flag: 'wx', mode: 0o600 });
    const profileBefore = digest(await readFile(marker));
    const observeProfileFiles = preservation ? await seedProfileFiles(profile) : undefined;
    const preservedFilesBefore = await observeProfileFiles?.();
    async function preserveSwapFiles(
        operation: 'repair' | 'update-distinct-version',
        afterVersion: string,
        candidateArchive: { name: string; bytes: number; sha256: string },
    ) {
        if (!preservation) return;
        assert.ok(observeProfileFiles && preservedFilesBefore);
        assert.deepEqual(candidateArchive, preservation.binding.package);
        const filesAfter = await observeProfileFiles();
        assert.deepEqual(filesAfter, preservedFilesBefore);
        const casePath = 'cases/linux-folder/' + operation + '.json';
        const caseBytes = await readBoundedReceiptBytes(
            path.join(evidenceRoot, casePath),
            128 * 1024,
        );
        const serviceBinding = 'linux-folder-preservation-input.json';
        await writeFile(path.join(evidenceRoot, serviceBinding), preservation.bytes, {
            flag: 'wx',
            mode: 0o600,
        });
        await writeFile(
            path.join(evidenceRoot, 'linux-folder-profile-swap-diagnostic.json'),
            JSON.stringify({
                schemaVersion: 1,
                kind: 'linux-folder-profile-swap-diagnostic',
                operation,
                sourceCommit,
                sourceTree,
                observerCommit,
                observerTree,
                runId,
                runAttempt,
                lane: 'linux-x64',
                candidateArchive,
                beforeVersion: version,
                afterVersion,
                predecessorArchive: archiveInput,
                profileFixture: 'synthetic-known-hosts-and-production-update-report-writer',
                filesBefore: preservedFilesBefore,
                filesAfter,
                caseEvidence: { path: casePath, ...digest(caseBytes) },
                serviceBinding: { path: serviceBinding, ...digest(preservation.bytes) },
                releaseAcceptance: false,
            }) + '\n',
            { flag: 'wx', mode: 0o600 },
        );
    }
    if (updateOnly) {
        const choice = path.resolve('release', asset);
        const next = await prepareInput(choice, stockVersion, 'successor');
        if (preservation)
            assert.deepEqual({ name: asset, ...next.archive }, preservation.binding.package);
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
            return { device: String(row.dev), inode: String(row.ino) };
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
        const activeInventory = await inspectInstalledCensus(installed, newManifest, uid);
        assert.deepEqual(activeInventory, nextInventory);
        const newOwnerRaw = await readFile(path.join(installed, SETUP_OWNER));
        const newRecordRaw = await readFile(path.join(installed, INSTALLATION_RECORD));
        const newJournalRaw = await readFile(activePath);
        const newOwner = JSON.parse(newOwnerRaw.toString('utf8'));
        const newRecord = validateInstallationRecord(JSON.parse(newRecordRaw.toString('utf8')));
        const newJournal = JSON.parse(newJournalRaw.toString('utf8'));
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
        const retainedRoot = await targetRoot(prior);
        const activeRoot = await targetRoot(installed);
        assert.deepEqual(retainedRoot, originalRoot);
        assert.notDeepEqual(activeRoot, originalRoot);
        const retainedInventory = await inspectInstalledCensus(prior, manifest, uid);
        assert.deepEqual(retainedInventory, installedInventory);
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
        const profileAfter = await artifactDigest(marker);
        const unrelatedAfter = await artifactDigest(other);
        assert.deepEqual(profileAfter, profileBefore);
        assert.deepEqual(unrelatedAfter, unrelatedBefore);
        assert.deepEqual(await artifactDigest(original), originalDigest);
        assert.deepEqual(await artifactDigest(choice), next.originalDigest);
        const build = await readFile(path.resolve('release-predecessor', 'synthetic-build.json'));
        const provenance = JSON.parse(build.toString('utf8'));
        assert.equal(provenance.kind, 'synthetic-managed-predecessor');
        assert.equal(provenance.sourceCommit, sourceCommit);
        assert.equal(provenance.sourceTree, sourceTree);
        assert.equal(provenance.version, version);
        assert.deepEqual(provenance.artifact, archiveInput);
        const rawRecords = {
            predecessorBuild: build,
            priorDescriptor: rawDescriptor,
            priorManifest: rawManifest,
            priorOwner: rawOwner,
            priorRecord: rawRecord,
            priorJournal: rawJournal,
            activeDescriptor: descriptor,
            activeManifest: newManifestRaw,
            activeOwner: newOwnerRaw,
            activeRecord: newRecordRaw,
            activeJournal: newJournalRaw,
        };
        const recordDirectory = path.join(
            evidenceRoot,
            'cases/linux-folder/update-distinct-version',
        );
        await mkdir(recordDirectory, { mode: 0o700 });
        const references = [];
        for (const [role, bytes] of Object.entries(rawRecords)) {
            const reference = linuxFolderUpdateEvidenceReference(role, bytes);
            await writeFile(path.join(evidenceRoot, reference.path), bytes, {
                flag: 'wx',
                mode: 0o600,
            });
            references.push([role, reference] as const);
        }
        const finalArchive = { name: asset, ...next.archive };
        const selected = { ...expected, version: stockVersion, artifacts: [finalArchive] };
        const observation = {
            kind: LINUX_FOLDER_CASES['linux-folder:update-distinct-version'],
            archiveInput: finalArchive,
            lineage,
            effect: {
                exitCode: result.status,
                signal: result.signal,
                explicitConfirmation: true,
                priorVersion: version,
                priorArchive: archiveInput,
                priorRoot: originalRoot,
                retainedRoot,
                activeRoot,
                retainedInventory,
                activeInventory,
                profileBefore,
                profileAfter,
                unrelatedBefore,
                unrelatedAfter,
                activeMenu: menuAfter,
                records: Object.fromEntries(references),
            },
        };
        inspectLinuxFolderInstaller(
            observation,
            { id: 'linux-folder:update-distinct-version' },
            selected,
        );
        await readLinuxFolderUpdateEvidence(
            observation,
            { evidence: references.map(([, reference]) => reference) },
            selected,
            (relative: string, maximum: number) =>
                readBoundedReceiptBytes(path.join(evidenceRoot, relative), maximum),
        );
        await mainCase(evidenceRoot, selected, 'update-distinct-version', observation);
        await preserveSwapFiles('update-distinct-version', stockVersion, finalArchive);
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
        await preserveSwapFiles('repair', version, archiveInput);
        return; // Distinct fixture: no damage, cleanup, Finalize, or app launch is claimed.
    }
    if (recoveryOnly) {
        const run = (operation: string) => {
            const result = spawnSync(
                '/usr/bin/python3',
                [
                    '-I',
                    '-B',
                    path.resolve('scripts/ci/linux-menu-packaged-install-pty.py'),
                    home,
                    installed,
                    version,
                    operation,
                ],
                { timeout: 115_000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
            );
            if (result.stderr) process.stderr.write(result.stderr);
            assert.equal(result.status, 0, `Packaged uninstall ${operation} did not complete.`);
            assert.equal(result.signal, null);
            return result;
        };
        const removal = maintenancePaths(installed).work + '-uninstall';
        const cut = run('interrupt-uninstall');
        const receipt =
            /^PACKAGED_UNINSTALL_INTERRUPTED signal=(9) index=(\d+) snapshot=([a-f0-9]{64})$/m.exec(
                cut.stdout,
            );
        assert.ok(receipt, 'No observed interruption of the packaged uninstall.');
        await assert.rejects(lstat(installed), { code: 'ENOENT' });
        const stateFile = path.join(removal, 'state.json');
        const paused = JSON.parse(await readFile(stateFile, 'utf8'));
        assert.equal(paused.phase, 'deleting');
        assert.equal(paused.snapshotSHA256, receipt[3]);
        assert.ok(paused.index >= Number(receipt[2]));
        const resumed = run('resume-uninstall');
        assert.match(resumed.stdout, /^PACKAGED_MENU_UNINSTALL_EXPLICIT_CONFIRMATION_OK$/m);
        const completed = JSON.parse(await readFile(stateFile, 'utf8'));
        assert.equal(completed.phase, 'complete');
        assert.equal(completed.snapshotSHA256, paused.snapshotSHA256);
        assert.ok(completed.index > paused.index);
        assert.equal(completed.menu, 'removed');
        for (const gone of [installed, menu.path, path.join(removal, 'menu.desktop')])
            await assert.rejects(lstat(gone), { code: 'ENOENT' });
        await mainCase(evidenceRoot, expected, 'interrupted-recovery', {
            kind: LINUX_FOLDER_CASES['linux-folder:interrupted-recovery'],
            archiveInput,
            lineage,
            effect: {
                exitCode: resumed.status,
                signal: resumed.signal,
                operation: 'uninstall-current',
                interruptedBy: 'SIGKILL',
                paused: {
                    phase: paused.phase,
                    index: paused.index,
                    snapshotSHA256: paused.snapshotSHA256,
                },
                completed: {
                    phase: completed.phase,
                    index: completed.index,
                    snapshotSHA256: completed.snapshotSHA256,
                },
                payloadAbsent: true,
                shortcutAbsent: true,
                archivedJournal: await artifactDigest(
                    path.join(removal, 'original-maintenance', 'journal.json'),
                ),
                profileSentinelBefore: profileBefore,
                profileSentinelAfter: await artifactDigest(marker),
                unrelatedBefore,
                unrelatedAfter: await artifactDigest(other),
            },
        });
        return;
    }
    // Real installed launch with only loopback in the runner-owned network namespace.
    const devices = (await readFile('/proc/net/dev', 'utf8'))
        .split('\n')
        .slice(2)
        .filter((line) => line.includes(':'))
        .map((line) => line.split(':')[0].trim());
    assert.deepEqual(devices, ['lo']);
    const profileFiles = await seedProfileFiles(profile);
    const profileFilesBefore = await profileFiles();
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
    const closed = new Promise<{ exitCode: number | null; signal: NodeJS.Signals | null }>(
        (resolve) => child.once('close', (exitCode, signal) => resolve({ exitCode, signal })),
    );
    let busy: Record<string, unknown> | undefined;
    let offline: Record<string, unknown> | undefined;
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
        const applicationProcessBefore = await installedProcessIdentity(child.pid, uid, installed);
        const runtime = await desktop.evaluate(({ app, BrowserWindow }) => ({
            packaged: app.isPackaged,
            version: app.getVersion(),
            rendererPID: BrowserWindow.getAllWindows()[0].webContents.getOSProcessId(),
        }));
        assert.equal(runtime.packaged, true);
        assert.equal(runtime.version, version);
        assert.ok(Number.isSafeInteger(runtime.rendererPID) && runtime.rendererPID > 0);
        const sandbox = await readFile(`/proc/${runtime.rendererPID}/status`, 'utf8');
        assert.match(sandbox, /^NoNewPrivs:\s+1$/m);
        assert.match(sandbox, /^Seccomp:\s+2$/m);
        const installedExecutable = await artifactDigest(
            path.join(installed, 'app/diagnostic-hub'),
        );
        const envelopeExecutable = await artifactDigest(
            path.join(outputRoot, 'app/diagnostic-hub'),
        );
        assert.deepEqual(installedExecutable, envelopeExecutable);
        offline = {
            networkInterfaces: devices,
            packaged: runtime.packaged,
            version: runtime.version,
            windowVisible: readiness.window.visible,
            disconnected: true,
            process: applicationProcessBefore,
            rendererSandbox: { pid: runtime.rendererPID, noNewPrivs: 1, seccomp: 2 },
            payload: {
                installedExecutable,
                envelopeExecutable,
                installedAsar: installedPayload,
                envelopeAsar: envelopePayload,
            },
        };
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
        assert.equal(refusal.signal, null);
        const status = /^PACKAGED_BUSY_STATUS exit=(78) submitted=(0)$/m.exec(refusal.stdout);
        assert.ok(status, 'Missing actual busy-refusal PTY status.');
        assert.match(refusal.stdout, /^PACKAGED_BUSY_UNINSTALL_REFUSED_BEFORE_CONFIRMATION$/m);
        const applicationProcessAfter = await installedProcessIdentity(child.pid, uid, installed);
        assert.deepEqual(applicationProcessAfter, applicationProcessBefore);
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
    const applicationClose = await closed;
    assert.deepEqual(applicationClose, { exitCode: 0, signal: null });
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
    assert.ok(offline);
    await mainCase(evidenceRoot, expected, 'offline-launch', {
        kind: LINUX_FOLDER_CASES['linux-folder:offline-launch'],
        archiveInput,
        lineage,
        effect: { ...offline, ...applicationClose, postCloseInventoryClear: true },
    });
    assert.ok(busy);
    await mainCase(evidenceRoot, expected, 'busy-refusal', {
        kind: 'linux-native-folder-busy-refusal/v1',
        archiveInput,
        lineage,
        effect: {
            ...busy,
            applicationClose,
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
    const profileFilesAfter = await profileFiles();
    assert.deepEqual(profileFilesAfter, profileFilesBefore);
    const afterMenuNames = (await readdir(menuDir)).sort();
    assert.deepEqual(afterMenuNames, beforeMenuNames);
    const removalExit = { exitCode: removed.status, signal: removed.signal };
    await mainCase(evidenceRoot, expected, 'profile-report-preservation', {
        kind: LINUX_FOLDER_CASES['linux-folder:profile-report-preservation'],
        archiveInput,
        lineage,
        effect: {
            ...removalExit,
            operation: 'remove',
            filesBefore: profileFilesBefore,
            filesAfter: profileFilesAfter,
        },
    });
    await mainCase(evidenceRoot, expected, 'owned-integrations', {
        kind: LINUX_FOLDER_CASES['linux-folder:owned-integrations'],
        archiveInput,
        lineage,
        effect: {
            ...removalExit,
            beforeNames: beforeMenuNames,
            installedNames: installedMenuNames,
            afterNames: afterMenuNames,
            ownedMenuName: path.basename(menu.path),
            installedMenu: digest(bytes),
            unrelatedMenuBefore: unrelatedBefore,
            unrelatedMenuAfter: await artifactDigest(other),
        },
    });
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
