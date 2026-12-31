import assert from 'node:assert/strict';
import path from 'node:path';
import { canonicalRecord, reviewSubject } from './release-review.mjs';
import { parseRecord, safeEvidencePath } from './installer-proof.mjs';

const appimage = 'Diagnostic-Hub-linux-x64.AppImage',
    folder = 'Diagnostic-Hub-linux-x64.tar.gz';
const buildInfo = 'linux-build-info.json';
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const roles = {
    repair: 'repair',
    'interrupted-recovery': 'recovery',
    'update-distinct-version': 'distinct-update',
};
const modes = {
    lifecycle: '--same-run-lifecycle',
    repair: '--same-run-repair',
    recovery: '--same-run-recovery',
    'distinct-update': '--distinct-update-only',
};
const namespace = { forcedCleanup: false, onlyObserverPID: 1, remainingDescendants: 0 };
const groupLimit = 6 * 1024 ** 2;
const logs = [
    'lifecycle-application',
    'lifecycle-busy-uninstall',
    'lifecycle-install',
    'lifecycle-repair',
    'lifecycle-uninstall-after-repair',
    'recovery-install',
    'recovery-interrupt-uninstall',
    'recovery-resume-uninstall',
    'removal-install',
    'removal-uninstall',
    'update-application',
    'update-busy-uninstall',
    'update-predecessor-repair',
    'update-predecessor',
    'update-uninstall-after-update',
    'update-update',
];
const candidates = [
    'lifecycle-candidate',
    'update-candidate',
    'recovery-candidate',
    'removal-candidate',
];
const profileFiles = [
    'before-knownHosts.json',
    'after-knownHosts.json',
    'before-updateReport.json',
    'after-updateReport.json',
];
const sets = {
    'linux/managed/streams.json': logs.map((log) => 'appimage/' + log + '.log'),
    'linux/managed/inputs.json': [...candidates, 'update-predecessor'].flatMap((k) =>
        ['build', 'release'].map((s) => 'appimage/' + k + '-' + s + '.json'),
    ),
    'linux/managed/profile.json': ['repair', 'update'].flatMap((op) =>
        profileFiles.map((file) => 'appimage/' + op + '-profile/' + file),
    ),
    'linux/folder/profile.json': ['repair', 'distinct-update'].flatMap((role) =>
        [...profileFiles, 'observation.json'].map(
            (file) => role + '/maintenance-profile-data/' + file,
        ),
    ),
};
function context(row, expected, tree = false) {
    for (const field of ['sourceCommit', 'runId', 'runAttempt', ...(tree ? ['sourceTree'] : [])])
        assert.equal(row[field], expected[field]);
}
function stamp({ bytes, sha256 }) {
    assert.ok(Number.isSafeInteger(bytes) && bytes > 0);
    assert.match(sha256, /^[0-9a-f]{64}$/);
    return { bytes, sha256 };
}
const tag = (id) => 'linux-appimage:' + id;
const folderId = (id) => 'linux-folder:' + id;
const folderRole = (file) => roles[file.split('/')[2].replace(/\.json$/, '')] ?? 'lifecycle';

// Keep the named raw streams together. Equal before/after files and repeated build inputs
// occur in the same native operation. Each original is retained and checked in order.
export function linuxRawReader(read, expected) {
    const prefix =
        'folder/linux-folder-witness-' + expected.runId + '-' + expected.runAttempt + '-';
    function source(file) {
        if (file.startsWith('appimage/')) return file;
        if (file.startsWith('cases/linux-folder/')) {
            const name = file.endsWith('/prior-install.json')
                ? 'cases/linux-folder/install.json'
                : file;
            return prefix + folderRole(file) + '/' + name;
        }
        if (file.startsWith('linux/pid1/'))
            return prefix + file.slice('linux/pid1/'.length).replace('.json', '-pid1.json');
        if (file === 'linux/managed/native.json')
            return 'appimage/managed-appimage-diagnostic.json';
        assert.match(file, /^(repair|distinct-update)\/maintenance-profile-data\//);
        return prefix + file;
    }
    return async (file, limit) => {
        if (!Object.hasOwn(sets, file)) return read(source(file), limit);
        const contents = [];
        for (const member of sets[file]) {
            const raw = await read(source(member), 512 * 1024);
            contents.push([member, raw.toString('base64')]);
        }
        return canonicalRecord(contents);
    };
}
async function streams(json, id, name) {
    const entries = await json(id, name, groupLimit);
    assert.deepEqual(
        entries.map((pair) => pair[0]),
        sets[name],
    );
    const result = new Map();
    for (const [key, data, ...extra] of entries) {
        const bytes = Buffer.from(data, 'base64');
        assert.equal(extra.length, 0);
        assert.ok(bytes.length > 0 && bytes.length <= 512 * 1024);
        assert.equal(bytes.toString('base64'), data);
        result.set(key, bytes);
    }
    return (file) => {
        assert.ok(result.has(file));
        return result.get(file);
    };
}

export function verifySavedData(role, bytes) {
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (role === 'knownHosts')
        assert.deepEqual(data, { 'example.invalid:22': 'SHA256:' + 'A'.repeat(43) });
    else {
        assert.equal(role, 'updateReport');
        assert.equal(data.application, 'Diagnostic Hub');
        assert.ok(
            Array.isArray(data.results) &&
                data.results.length > 0 &&
                data.summary &&
                data.diagnostics?.length === data.results.length,
        );
    }
    return reviewSubject(bytes);
}
function profile(read, records) {
    const evidence = {};
    for (const role of ['knownHosts', 'updateReport']) {
        let before;
        for (const phase of ['before', 'after']) {
            const name = phase + '-' + role + '.json',
                bytes = read(name),
                value = records[phase][role];
            assert.equal(value.name, name);
            assert.deepEqual(stamp(value), verifySavedData(role, bytes));
            if (before)
                assert.ok(before.equals(bytes), 'Maintenance changed a saved profile file.');
            else before = bytes;
        }
        evidence[role] = reviewSubject(before);
    }
    return evidence;
}

async function folderReplay({ expected, json, raw, complete, required, files }) {
    const info = new Map();
    let runtime;
    const sample = await streams(
        json,
        folderId('profile-report-preservation'),
        'linux/folder/profile.json',
    );
    for (const id of required.filter((x) => x.startsWith('linux-folder:'))) {
        const item = id.split(':')[1],
            role = roles[item] ?? 'lifecycle',
            file = 'cases/linux-folder/' + item;
        const envelope = await json(id, file + '.json'),
            obs = envelope.observation;
        if (!info.has(role)) {
            const row = await json(id, 'linux/pid1/' + role + '.json');
            context(row, expected);
            assert.equal(row.role, role);
            assert.deepEqual(row.before, [1]);
            assert.deepEqual(row.after, [1]);
            assert.deepEqual(row.interfaces, ['lo']);
            assert.equal(row.worker.exitCode, 0);
            assert.ok(Number.isSafeInteger(row.worker.pid) && row.worker.pid > 1);
            assert.equal(row.worker.mode, modes[role]);
            assert.ok(
                row.uid > 0 && row.runtime.platform === 'linux' && row.runtime.arch === 'x64',
            );
            assert.equal(row.runtime.node, '24.22.0');
            assert.match(row.runtime.executableSHA256, /^[a-f0-9]{64}$/);
            assert.ok(path.posix.isAbsolute(row.runtime.executable));
            for (const key of ['mnt', 'pid', 'net']) {
                const value = row.namespaces[key];
                assert.match(value, new RegExp('^' + key + ':\\[\\d+\\]$'));
                // Namespace inode numbers can be reused after the prior PID 1 exits.
                // Each case independently observes a sole PID 1 before and after the worker.
            }
            assert.ok(Array.isArray(row.adopted) && row.adopted.length <= 4096);
            const pids = new Set([1, row.worker.pid]);
            for (const child of row.adopted) {
                assert.ok(Number.isInteger(child.pid) && child.pid > 1 && !pids.has(child.pid));
                pids.add(child.pid);
                assert.ok(
                    Number.isSafeInteger(child.status) && child.status >= 0 && child.status < 65536,
                );
                assert.equal(child.status, 0, 'Abnormal adopted process exit.');
                assert.equal(child.returnCode, 0);
            }
            runtime ??= row.runtime;
            assert.deepEqual(row.runtime, runtime);
            info.set(role, row);
        }
        if (role === 'repair' || role === 'recovery') await raw(id, file + '/prior-install.json');
        if (item === 'update-distinct-version') {
            assert.ok(obs.effect.launch);
            assert.equal(obs.effect.priorVersion, '0.5.99');
            for (const ref of Object.values(obs.effect.records)) {
                safeEvidencePath(ref.path);
                assert.match(
                    ref.path,
                    /^cases\/linux-folder\/update-distinct-version\/[a-zA-Z-]+\.json$/,
                );
                const bytes = await raw(id, ref.path, 4 * 1024 ** 2);
                assert.deepEqual(reviewSubject(bytes), stamp(ref));
            }
        }
        if (role === 'repair' || role === 'distinct-update') {
            const dir = role + '/maintenance-profile-data/',
                claim = parseRecord(sample(dir + 'observation.json'));
            context(claim, expected, true);
            assert.equal(claim.kind, 'native-linux-folder-maintenance-profile-preservation');
            assert.equal(claim.operation, role === 'repair' ? 'repair' : 'update');
            assert.deepEqual(
                claim.prior,
                role === 'repair' ? envelope.package : obs.effect.priorArchive,
            );
            assert.deepEqual(claim.successor, envelope.package);
            for (const key of ['priorTransaction', 'successorTransaction', 'installationId'])
                assert.match(claim[key], uuid);
            assert.notEqual(claim.priorTransaction, claim.successorTransaction);
            if (role === 'distinct-update')
                for (const [field, transaction] of [
                    ['priorOwner', 'priorTransaction'],
                    ['activeOwner', 'successorTransaction'],
                ]) {
                    const owner = JSON.parse(files.get(obs.effect.records[field].path));
                    assert.equal(owner.installationId, claim.installationId);
                    assert.equal(owner.transactionId, claim[transaction]);
                }
            assert.equal(claim.records.length, 4);
            const refs = { before: {}, after: {} };
            for (const row of claim.records) {
                assert.ok(
                    Object.hasOwn(refs, row.phase) &&
                        ['knownHosts', 'updateReport'].includes(row.role),
                );
                refs[row.phase][row.role] = row;
            }
            profile((name) => sample(dir + name), refs);
        }
        complete(
            id,
            [
                'python3',
                '-I',
                '-B',
                'scripts/ci/linux-folder-pid1.py',
                runtime.executable,
                modes[role],
            ],
            obs,
        );
    }
    assert.equal(info.size, 4);
    return runtime;
}
function event(row, operation, exitCode = 0, confirm = true) {
    assert.equal(row.operation, operation);
    assert.equal(row.exitCode, exitCode);
    assert.equal(row.confirmationSubmitted, confirm);
    if (confirm)
        for (const role of ['retainedEnvelope', 'retainedManagedEnvelope'])
            if (row[role]) stamp(row[role]);
}
function installed(row, version, archive) {
    assert.equal(row.version, version);
    assert.deepEqual(stamp(row.payload[appimage]), stamp(archive));
    assert.equal(row.payload[appimage].mode, '0o700');
    assert.equal(row.payload['launch-diagnostic-hub'].mode, '0o700');
    for (const key of ['menu', 'manifest', 'owner', 'record']) stamp(row[key]);
    for (const key of ['installationId', 'transactionId']) assert.match(row[key], uuid);
    return row;
}
function replacement(row, prior, version, archive) {
    const next = installed(row.active, version, archive);
    assert.notDeepEqual(next.root, prior.root);
    assert.notEqual(next.transactionId, prior.transactionId);
    assert.equal(next.installationId, prior.installationId);
    assert.deepEqual(row.retainedPrevious, prior);
    stamp(row.journal);
    stamp(row.completedJournal);
    return next;
}
function launch(row, owner) {
    assert.deepEqual(row.normalClose, {
        exitCode: 0,
        launchGroupGone: true,
        privateExtractionRemoved: true,
    });
    assert.deepEqual(row.privateNamespaceImmediatelyAfterClose, namespace);
    event(row.busyRefusal, 'uninstall-current', 78, false);
    assert.equal(row.busyRefusal.installedUnchanged, true);
    assert.equal(row.activityHeld.probeExitCode, 75);
    assert.deepEqual(row.activityReleased, { ...row.activityHeld, probeExitCode: 0 });
    const runtime = row.exactRuntime;
    assert.deepEqual(runtime.appimage, owner.payload[appimage]);
    const files = ['diagnostic-hub', 'resources/app.asar'];
    for (const map of [runtime.liveFiles, runtime.extractedIndependentReference])
        assert.deepEqual(Object.keys(map).sort(), files);
    for (const name of files)
        assert.deepEqual(
            stamp(runtime.liveFiles[name]),
            runtime.extractedIndependentReference[name],
        );
    const { outer, main, width, height, sampleColors, extractionMode } = row.window;
    assert.equal(extractionMode, 'extract-and-run');
    assert.ok(width > 0 && height > 0 && sampleColors > 1);
    assert.ok(
        outer.pid > 1 &&
            main.pid > 1 &&
            outer.pid !== main.pid &&
            main.parent === outer.pid &&
            BigInt(outer.startTicks) <= BigInt(main.startTicks),
    );
    for (const [process, file] of [
        [outer, runtime.appimage],
        [main, runtime.liveFiles['diagnostic-hub']],
    ]) {
        assert.equal(process.dev, file.dev);
        assert.equal(process.ino, file.ino);
        assert.ok(path.posix.isAbsolute(process.exe));
    }
    assert.equal(path.posix.basename(outer.exe), appimage);
    assert.equal(path.posix.basename(path.posix.dirname(outer.exe)), 'installed');
    assert.match(
        main.exe,
        /^\/tmp\/dh-ai\.[A-Za-z0-9]{8}\/appimage_extracted_[a-f0-9]{32}\/diagnostic-hub$/,
    );
    return runtime.extractedIndependentReference;
}

function sourceRecord(read, key, row, expected) {
    const candidate = key !== 'update-predecessor';
    const version = candidate ? expected.version : '0.5.99',
        tag = 'v' + version;
    assert.equal(row.version, version);
    assert.equal(row.sourceCommit, expected.sourceCommit);
    const original = read('appimage/' + key + '-build.json'),
        meta = candidate ? JSON.parse(original.toString('utf8')) : parseRecord(original);
    if (candidate) assert.deepEqual(original, Buffer.from(JSON.stringify(meta, null, 4) + '\n'));
    assert.equal(meta.version, version);
    assert.equal(meta.commit, expected.sourceCommit);
    assert.equal(meta.platform, 'linux');
    assert.equal(meta.arch, 'x64');
    if (candidate) {
        const actual = expected.artifacts.find((x) => x.name === buildInfo);
        assert.deepEqual(reviewSubject(original), stamp(actual));
        assert.deepEqual(row.stagedBuild, stamp(actual));
    }
    const root = 'https://github.com/brucerry/embedded-linux-diagnostic-hub/releases';
    const release = parseRecord(read('appimage/' + key + '-release.json'));
    const assets = [];
    for (const leaf of [folder, appimage]) {
        const value = stamp(row.exactInputs[leaf]),
            selected = stamp(expected.artifacts.find((r) => r.name === leaf));
        assert.equal(meta.assets[leaf], value.sha256);
        if (candidate) assert.deepEqual(value, selected);
        else assert.notEqual(value.sha256, selected.sha256);
        assets.push({
            name: leaf,
            size: value.bytes,
            browser_download_url: root + '/download/' + tag + '/' + leaf,
        });
    }
    assert.deepEqual(release, {
        tag_name: tag,
        target_commitish: expected.sourceCommit,
        draft: false,
        prerelease: false,
        html_url: root + '/tag/' + tag,
        assets,
    });
    assert.ok(row.donor.members > 0 && row.donor.members <= 20000);
    return { bootstrap: stamp(row.donor.bootstrap), executable: stamp(row.donor.executable) };
}
function terminal(read, role) {
    const line = new TextDecoder('utf-8', { fatal: true })
        .decode(read('appimage/' + role + '.log'))
        .replaceAll('\r', '');
    if (role.endsWith('-busy-uninstall'))
        assert.equal(line, 'Linux installer child refused; source envelope remains retained.\n');
    else if (!role.endsWith('-application')) {
        const op = role.includes('uninstall')
            ? 'uninstall-current'
            : role.endsWith('-repair')
              ? 'repair'
              : role.endsWith('-update')
                ? 'update'
                : 'install';
        assert.ok(
            line.includes('Operation: ' + op + '\n') &&
                line.includes('Enter/cancel leaves everything unchanged: apply menu'),
        );
        if (op !== 'uninstall-current')
            assert.ok(
                line.includes(
                    'Candidate version: ' +
                        (role.includes('predecessor') ? '0.5.99' : '0.6.0') +
                        '\n',
                ),
            );
        assert.ok(
            line.includes(
                'Installed version: ' +
                    (op === 'install'
                        ? 'none'
                        : op === 'update' || role.includes('predecessor')
                          ? '0.5.99'
                          : '0.6.0') +
                    '\n',
            ),
        );
        if (role === 'recovery-resume-uninstall')
            assert.match(line, /Linux current payload and reviewed menu shortcut removed/);
        else
            assert.equal(
                line.includes('Linux installer child completed;'),
                role !== 'recovery-interrupt-uninstall',
            );
    }
    return line;
}
function preserved(row) {
    assert.deepEqual(Object.keys(row).sort(), [
        'diagnostic-retained-report.txt',
        'unrelated.desktop',
    ]);
    for (const item of Object.values(row)) stamp(item);
}
export async function linuxInstallerProof(collect) {
    const { expected, raw, json, required, complete } = collect;
    const runtime = await folderReplay(collect);
    const artifact = expected.artifacts.find((a) => a.name === appimage);
    const original = await raw(tag('install'), 'linux/managed/native.json', 512 * 1024),
        report = parseRecord(original);
    context(report, expected);
    assert.equal(report.schemaVersion, 1);
    assert.equal(report.kind, 'linux-managed-appimage-native-lifecycle-diagnostic');
    assert.equal(report.releaseAcceptance, false);
    assert.equal(report.status, 'diagnostic-complete');
    const { host, cases: c } = report;
    assert.ok(host.uid > 0);
    assert.equal(host.kernel, runtime.osRelease);
    assert.deepEqual(host.privateNamespaceBefore, namespace);
    assert.deepEqual(host.privateNamespaceAfter, namespace);
    for (const [key, name] of [
        ['mountNamespace', 'mnt'],
        ['netNamespace', 'net'],
        ['pidNamespace', 'pid'],
    ]) {
        assert.match(host[key], new RegExp('^' + name + ':\\[\\d+\\]$'));
    }
    const readInput = await streams(json, tag('install'), 'linux/managed/inputs.json');
    const readLog = await streams(json, tag('busy-refusal'), 'linux/managed/streams.json');
    const readProfile = await streams(
        json,
        tag('profile-report-preservation'),
        'linux/managed/profile.json',
    );
    const transcript = new Map(logs.map((k) => [k, terminal(readLog, k)]));
    const {
        install: first,
        repair,
        distinctUpdate: update,
        interruptedRecovery: recovery,
        uninstall: removal,
    } = c;
    let donor;
    for (const [index, source] of [
        first.source,
        update.candidateSource,
        recovery.source,
        removal.source,
    ].entries()) {
        const current = sourceRecord(readInput, candidates[index], source, expected);
        donor ??= current;
        assert.deepEqual(current, donor);
    }
    sourceRecord(readInput, 'update-predecessor', update.predecessorSource, expected);
    for (const install of [
        first,
        update.initialInstall,
        recovery.initialInstall,
        removal.initialInstall,
    ])
        event(install, 'install');
    const start = installed(first.installed, expected.version, artifact);
    const live = launch(c.launch, start);
    event(repair, 'repair');
    const repaired = replacement(repair, start, expected.version, artifact);
    for (const role of [
        'lifecycle-install',
        'lifecycle-repair',
        'lifecycle-uninstall-after-repair',
    ])
        assert.ok(transcript.get(role).includes('/profiles/' + start.installationId));
    const priorArchive = update.predecessorSource.exactInputs[appimage],
        prior = installed(update.prior, '0.5.99', priorArchive);
    assert.notEqual(prior.installationId, start.installationId);
    event(update.predecessorRepair, 'repair');
    const previous = replacement(update.predecessorRepair, prior, '0.5.99', priorArchive);
    event(update, 'update');
    const successor = replacement(update, previous, expected.version, artifact);
    for (const role of [
        'update-predecessor',
        'update-predecessor-repair',
        'update-update',
        'update-uninstall-after-update',
    ])
        assert.ok(transcript.get(role).includes('/profiles/' + prior.installationId));
    assert.deepEqual(update.successorLaunch.privateNamespaceBeforeLaunch, namespace);
    assert.deepEqual(launch(update.successorLaunch, successor), live);
    assert.deepEqual(update.preservationAfterLaunch, update.preservation);
    const saved = {};
    for (const [operation, row] of Object.entries({ repair, update })) {
        assert.equal(row.savedProfileFiles.scope, operation + '-profile');
        saved[operation] = profile(
            (name) => readProfile('appimage/' + operation + '-profile/' + name),
            row.savedProfileFiles,
        );
        event(row.uninstall, 'uninstall-current');
        for (const key of ['currentAbsent', 'ownedMenuAbsent', 'journalsPreserved'])
            assert.equal(row.uninstall[key], true);
        preserved(row.preservation);
        assert.deepEqual(row.preservation, row.uninstall.preservation);
    }
    assert.deepEqual(saved.repair, saved.update);
    event(removal, 'uninstall-current');
    assert.deepEqual(removal.absentAfter, { ownedMenu: true, payload: true });
    preserved(removal.preservation);
    const { interrupted, resumed, finalProgress: final } = recovery;
    event(interrupted, 'uninstall-current', -9);
    event(resumed, 'uninstall-current');
    preserved(recovery.preservation);
    const cut = interrupted.interruption,
        progress = cut.progress;
    assert.equal(cut.signal, 9);
    assert.equal(cut.ownedSessionGone, true);
    assert.equal(cut.installer.parent, cut.bootstrap.pid);
    assert.equal(cut.bootstrap.parent, 1);
    for (const key of ['dev', 'ino'])
        assert.equal(resumed.sameVerifiedInstaller[key], cut.installer[key]);
    assert.deepEqual(stamp(resumed.sameVerifiedInstaller), donor.executable);
    for (const key of ['retainedEnvelope', 'retainedManagedEnvelope'])
        assert.deepEqual(interrupted[key], resumed[key]);
    assert.deepEqual(cut.progressAfterExit, progress);
    assert.equal(progress.phase, 'deleting');
    assert.equal(final.phase, 'complete');
    assert.equal(final.menu, 'removed');
    assert.ok(
        Number.isSafeInteger(final.index) &&
            Number.isSafeInteger(progress.index) &&
            final.index > progress.index &&
            progress.index >= 0,
    );
    assert.equal(progress.snapshotSHA256, stamp(cut.snapshot).sha256);
    assert.equal(final.snapshotSHA256, progress.snapshotSHA256);
    const facts = {
        install: { donor, installed: start },
        'offline-launch': {
            window: c.launch.window,
            files: live,
            retired: c.launch.privateNamespaceImmediatelyAfterClose,
            closed: c.launch.normalClose,
        },
        'busy-refusal': {
            held: c.launch.activityHeld,
            refusal: c.launch.busyRefusal,
            released: c.launch.activityReleased,
        },
        repair: {
            before: start.transactionId,
            after: repaired.transactionId,
            retained: repair.retainedPrevious.root,
            active: repaired.root,
            journal: repair.journal,
        },
        'update-distinct-version': {
            priorArchive,
            priorTransaction: previous.transactionId,
            successor,
            closed: update.successorLaunch.normalClose,
        },
        'interrupted-recovery': {
            signal: cut.signal,
            progress,
            final,
            installer: cut.installer,
            reused: resumed.sameVerifiedInstaller,
        },
        'profile-report-preservation': saved,
        'owned-integrations': {
            initial: start.menu,
            repaired: repaired.menu,
            updated: successor.menu,
            after: removal.absentAfter,
            unrelated: removal.preservation['unrelated.desktop'],
        },
        remove: {
            operation: removal.operation,
            absent: removal.absentAfter,
            preserved: removal.preservation,
        },
    };
    for (const id of required.filter((x) => x.startsWith('linux-appimage:'))) {
        const details = facts[id.split(':')[1]];
        assert.ok(details);
        complete(
            id,
            [
                'python3',
                '-I',
                '-B',
                'scripts/ci/linux-managed-appimage-diagnostic.py',
                '--interrupt-uninstall',
                '--require-private-pid-namespace',
            ],
            {
                kind: 'linux-managed-action/v1',
                caseId: id,
                source: reviewSubject(original),
                details,
            },
        );
    }
    return runtime;
}
