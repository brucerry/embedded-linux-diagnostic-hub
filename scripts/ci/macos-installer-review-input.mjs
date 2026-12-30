import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstat, mkdir, realpath, writeFile } from 'node:fs/promises';
import { release as osRelease } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBoundedReceiptBytes } from '../lib/bounded-receipt-json.mjs';
import { inspectInstallerCaseObservation } from '../lib/installer-lifecycle-evidence.mjs';
import { checkRetainedMacInstallerActions } from '../lib/macos-installer-actions.mjs';
import { readMacOfflineRecords } from '../lib/macos-offline-lifecycle.mjs';
import { macAsset, macManifest, validateMacManifest } from '../lib/macos-release.mjs';
import { digest, hashFile, installerCases, laneFiles } from '../lib/staged-artifact-gate.mjs';

const sourceCommit = 'f33f464ee337ca154630480a07977384198769ce';
const sourceTree = 'c1bf6acdce3472f6ccb89240edd70b986d13d7b6';
const retirementObserver = 'e38108c0a0aa3b86d1a9ae914bcbd786b43a957c';
const priorCommit = '2f84f429214633374e56159296b87c188d64c5f2';
const priorZIP = {
    'darwin-arm64': '4de352d3b2fbef11ccb1a347dbc40478ea6b5ca9dfde02626e8f3b8139d3bef3',
    'darwin-x64': '9511bcba6e49281f6b42fb92cb8d814e1d5374c842be5906b10db1ad0424efe9',
};
const priorInfo = {
    'darwin-arm64': '720c5dded19945d1b81f0b83378c1b3ae10a5034b1dec8050df2de613bcb9deb',
    'darwin-x64': 'c10dd6af3651e6e6717d0f0ffc1dc620321a21fdf58dcd3602ca78b9d88788e8',
};
const contextFields = ['version', 'sourceCommit', 'sourceTree', 'lane', 'runId', 'runAttempt'];
const sha = /^[a-f0-9]{64}$/;
const maximumZIP = 512 * 1024 ** 2;
const maximumFile = 256 * 1024;
const maximumTotal = 8 * 1024 ** 2;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const text = (value) => decoder.decode(value);
const json = (value) => JSON.parse(text(value));
const reference = (file, bytes) => ({ path: file, bytes: bytes.length, sha256: digest(bytes) });
const context = (value, keys = contextFields) =>
    Object.fromEntries(keys.map((field) => [field, value[field]]));

function sameContext(record, selected, keys) {
    assert.deepEqual(context(record, keys), context(selected, keys));
}

function nativeRecordPath(file, lane) {
    if (file === 'cases/macos-bundle/offline-launch.json') return true;
    const [first, second, third, ...rest] = file.split('/');
    if (first === 'evidence' && third === undefined)
        return (
            [
                'admission.json',
                'observation.json',
                'stages.json',
                'terminal-index.json',
                macManifest(lane.slice(7)),
            ].includes(second) || /^child-[0-9]+\.(stdout|stderr)$/.test(second)
        );
    return (
        rest.length === 0 &&
        second === 'evidence' &&
        installerCases(lane).includes('macos-bundle:' + first) &&
        /^(installed-payload-[0-9]+|app-[0-9]+-(prequit|closure))\.json$/.test(third)
    );
}

function processIdentity(value) {
    assert.ok(Number.isSafeInteger(value.pid) && value.pid > 1);
    assert.ok(Number.isSafeInteger(value.auditVersion) && value.auditVersion > 0);
    assert.match(value.startTime, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{1,9}Z$/);
    return `${value.pid}:${value.startTime}`;
}

function replayRetirement(report) {
    const { events, appEvents, streamFirstSequence: first, streamLastSequence: last } = report;
    assert.ok(
        Number.isSafeInteger(first) && first >= 0 && Number.isSafeInteger(last) && last > first,
    );
    assert.ok(Array.isArray(events) && events.length <= 32);
    assert.ok(Array.isArray(appEvents) && appEvents.length <= 256 && appEvents.length > 3);
    const ordered = [...events, ...appEvents].sort((a, b) => a.sequence - b.sequence);
    for (const [index, event] of ordered.entries())
        assert.ok(
            Number.isSafeInteger(event.sequence) &&
                event.sequence >= first &&
                event.sequence <= last &&
                (index === 0 || event.sequence > ordered[index - 1].sequence),
        );

    const boundary = (role) => {
        const matching = events.filter((event) => event.role === role);
        assert.ok(matching.length === 2 || (matching.length === 3 && matching[0].kind === 'fork'));
        const [execution, exit] = matching.slice(-2);
        assert.equal(execution.kind, 'exec');
        assert.equal(execution.trueExecutable, true);
        assert.equal(exit.kind, 'exit');
        assert.equal(exit.waitStatus, 0);
        assert.equal(processIdentity(execution.process), processIdentity(exit.process));
        return { start: matching[0].sequence, end: exit.sequence };
    };
    const before = boundary('before-installed-app-launch');
    const after = boundary('after-witness-quit');
    const absent = boundary('after-app-process-absence');
    assert.ok(
        before.end < appEvents[0].sequence &&
            appEvents.at(-1).sequence < after.start &&
            after.end < absent.start &&
            absent.end === last,
    );

    const active = new Map(),
        used = new Set();
    const root = processIdentity(report.app.root);
    assert.equal(appEvents[1].kind, 'exec');
    let rootExited = false;
    for (const [index, event] of appEvents.entries()) {
        assert.ok(index === 0 || event.sequence > appEvents[index - 1].sequence);
        const key = processIdentity(event.process);
        const identity = event.process.auditVersion;
        if (event.kind === 'fork') {
            assert.ok(!used.has(key) && used.size < 64);
            if (index === 0) assert.ok(key === root && event.root === true);
            else assert.equal(active.get(processIdentity(event.parent)), event.parent.auditVersion);
            active.set(key, identity);
            used.add(key);
        } else if (event.kind === 'exec') {
            assert.ok(active.has(key));
            if (index === 1) {
                assert.equal(key, root);
                assert.equal(event.root, true);
                assert.deepEqual(event.process, report.app.root);
            }
            active.set(key, identity);
        } else {
            assert.equal(event.kind, 'exit');
            assert.equal(active.get(key), identity);
            assert.ok(
                Number.isSafeInteger(event.waitStatus) &&
                    event.waitStatus >= 0 &&
                    event.waitStatus <= 65535,
            );
            active.delete(key);
            if (key === root) {
                assert.equal(event.sequence, report.app.rootExitSequence);
                assert.equal(event.waitStatus, 0);
                rootExited = true;
            }
        }
    }
    assert.ok(rootExited && active.size === 0 && used.size > 1);
    return {
        processInstances: used.size,
        beforeLaunchSequence: before.end,
        afterAbsenceSequence: last,
    };
}

/** Replay retained observations without issuing an installer qualification or review. */
export async function verifyMacInstallerReviewInputs(selected, { native, retirement }) {
    assert.equal(selected.sourceCommit, sourceCommit);
    assert.equal(selected.sourceTree, sourceTree);
    assert.match(selected.runId, /^[1-9][0-9]{0,31}$/);
    assert.match(selected.runAttempt, /^[1-9][0-9]{0,31}$/);
    const { lane, version, runtime, artifacts, manifest, diagnosticSourceCommit } = selected;
    assert.ok(['darwin-arm64', 'darwin-x64'].includes(lane));
    const arch = lane.slice(7);
    assert.deepEqual(
        artifacts.map(({ name }) => name),
        laneFiles(version, lane),
    );
    const byName = Object.fromEntries(artifacts.map((item) => [item.name, item]));
    const zip = byName[macAsset(arch)];
    const info = byName[macManifest(arch)];
    validateMacManifest(manifest, { arch, version, commit: sourceCommit, sha256: zip.sha256 });
    assert.equal(runtime.platform, 'darwin');
    assert.equal(runtime.arch, arch);
    assert.match(runtime.node, /^24\./);
    assert.match(runtime.executableSHA256, sha);
    assert.ok(path.isAbsolute(runtime.executable));

    const nativeFiles = new Map(),
        retirementFiles = new Map();
    const nativeRecord = 'hosted-installer-observation.json';
    const hostedBytes = await native(nativeRecord, 65536);
    nativeFiles.set(nativeRecord, hostedBytes);
    const hosted = json(hostedBytes);
    sameContext(hosted, selected);
    assert.equal(hosted.kind, 'macos-hosted-installer-observation');
    assert.equal(hosted.schemaVersion, 1);
    assert.equal(hosted.status, 'verified');
    assert.equal(hosted.releaseAcceptance, false);
    assert.deepEqual(hosted.artifacts, artifacts);
    assert.equal(hosted.priorArchive, priorZIP[lane]);
    assert.equal(hosted.priorCommit, priorCommit);
    assert.equal(hosted.priorVersion, '0.5.2');
    assert.ok(Array.isArray(hosted.retained) && hosted.retained.length <= 128);
    let size = hostedBytes.length;
    for (const ref of hosted.retained) {
        assert.equal(typeof ref.path, 'string');
        assert.ok(nativeRecordPath(ref.path, lane), 'Unrecognized native review record.');
        assert.ok(!nativeFiles.has(ref.path));
        assert.ok(Number.isSafeInteger(ref.bytes) && ref.bytes >= 0 && ref.bytes <= maximumFile);
        if (ref.bytes === 0) assert.match(ref.path, /^evidence\/child-[0-9]+\.(stdout|stderr)$/);
        size += ref.bytes;
        assert.ok(size <= maximumTotal);
        const bytes = await native(ref.path, ref.bytes);
        assert.deepEqual(reference(ref.path, bytes), ref);
        nativeFiles.set(ref.path, bytes);
    }
    const group = ['version', 'sourceCommit', 'sourceTree'];
    const observed = json(nativeFiles.get('evidence/observation.json'));
    const stages = json(nativeFiles.get('evidence/stages.json'));
    const admission = json(nativeFiles.get('evidence/admission.json'));
    sameContext(observed, selected, [...group, 'lane']);
    sameContext(stages.context, selected, group);
    assert.deepEqual(observed.artifacts, artifacts);
    assert.deepEqual(stages.artifacts, artifacts);
    assert.deepEqual(observed.runtime, runtime);
    assert.deepEqual(stages.runtime, runtime);
    assert.equal(observed.status, 'blocked');
    assert.equal(observed.review, null);
    assert.equal(observed.reason, 'NATIVE_LIFECYCLE_NOT_QUALIFIED');
    assert.deepEqual(
        observed.cases.map((item) => item.id),
        installerCases(lane),
    );
    assert.ok(
        observed.cases.every(
            ({ status, qualificationStatus }) =>
                status === 'verified' && qualificationStatus === 'unverified',
        ),
    );
    const runtimePins = admission.pins.filter(({ role }) => role === 'node');
    assert.equal(runtimePins.length, 1);
    assert.equal(runtimePins[0].path, runtime.executable);
    assert.equal(runtimePins[0].sha256, runtime.executableSHA256);
    assert.equal(admission.current.zipBytes, zip.bytes);
    assert.equal(admission.current.zipSHA256, zip.sha256);
    assert.equal(admission.current.infoSHA256, info.sha256);
    assert.equal(admission.prior.zipSHA256, priorZIP[lane]);
    assert.equal(admission.prior.infoSHA256, priorInfo[lane]);

    const actions = stages.nativeActionResults;
    assert.equal(actions.status, 'verified');
    await checkRetainedMacInstallerActions(actions, {
        lane,
        fixtureParent: admission.root,
        bundleIdentifier: manifest.bundleIdentifier,
        current: {
            version,
            sourceCommit,
            zipSHA256: zip.sha256,
            asarSHA256: manifest.asarSHA256,
            zipPath: admission.current.zip,
        },
        previous: {
            version: hosted.priorVersion,
            sourceCommit: priorCommit,
            zipSHA256: priorZIP[lane],
            asarSHA256: actions.bindings.previous.asarSHA256,
            zipPath: admission.prior.zip,
        },
    });
    const offlinePath = 'cases/macos-bundle/offline-launch.json';
    const offline = json(nativeFiles.get(offlinePath));
    const nativeOffline = inspectInstallerCaseObservation(
        offline,
        {
            id: 'macos-bundle:offline-launch',
            evidence: hosted.retained,
        },
        selected,
    );
    assert.deepEqual(offline.observation.shippingBuildInfo, manifest);
    await readMacOfflineRecords(offline.observation, async (file, maximum) => {
        const bytes = nativeFiles.get(file);
        assert.ok(bytes && bytes.length <= maximum);
        return bytes;
    });
    const infoPath = 'evidence/' + info.name;
    assert.deepEqual(reference(infoPath, nativeFiles.get(infoPath)), {
        path: infoPath,
        bytes: info.bytes,
        sha256: info.sha256,
    });

    for (const file of ['process-observation.json', 'busy-refusal.json', 'busy-prequit.json'])
        retirementFiles.set(
            file,
            await retirement(file, file === 'busy-prequit.json' ? 8192 : 128 * 1024),
        );
    const report = json(retirementFiles.get('process-observation.json'));
    const busy = json(retirementFiles.get('busy-refusal.json'));
    const prequit = json(retirementFiles.get('busy-prequit.json'));
    sameContext(
        report,
        selected,
        contextFields.filter((field) => field !== 'version'),
    );
    sameContext(
        prequit,
        selected,
        contextFields.filter((field) => field !== 'lane'),
    );
    assert.equal(report.diagnosticSourceCommit, diagnosticSourceCommit);
    assert.equal(report.observerSourceCommit ?? report.diagnosticSourceCommit, retirementObserver);
    assert.equal(report.schemaVersion, 1);
    assert.equal(report.kind, 'macos-independent-app-process-observation');
    assert.equal(report.releaseAcceptance, false);
    assert.equal(report.darwinKernelRelease, runtime.osRelease);
    assert.equal(report.status, 'installed-app-processes-observed-retired');
    for (const key of [
        'observerReady',
        'launchAnchorReached',
        'launchAnchorAcknowledged',
        'allObservedAppProcessIdsAbsent',
    ])
        assert.equal(report[key], true);
    assert.ok(
        Number.isSafeInteger(report.streamBytesRead) &&
            report.streamBytesRead > 0 &&
            report.streamBytesRead <= 384 * 1024 ** 2,
    );
    assert.ok(
        Number.isSafeInteger(report.observerElapsedMs) &&
            report.observerElapsedMs > 0 &&
            report.observerElapsedMs <= 250_000,
    );
    assert.deepEqual(report.app.archive, zip);
    assert.deepEqual(report.app.installedPayload, manifest.payloadIdentity);
    assert.equal(report.app.installedExecutable.sha256, manifest.payloadIdentity.executableSHA256);
    assert.equal(report.app.offlineWitnessSHA256, digest(retirementFiles.get('busy-refusal.json')));
    assert.equal(report.app.prequitWitnessSHA256, digest(retirementFiles.get('busy-prequit.json')));
    inspectInstallerCaseObservation(busy, { id: 'macos-bundle:busy-refusal' }, selected);
    assert.deepEqual(busy.observation.shippingBuildInfo, manifest);
    assert.equal(prequit.kind, 'diagnostic-mac-busy-prequit');
    assert.equal(prequit.pid, report.app.root.pid);
    assert.equal(busy.observation.closed.pid, prequit.pid);
    assert.deepEqual(prequit.held, busy.observation.held);
    assert.deepEqual(prequit.afterRefusal, busy.observation.afterRefusal);
    const retirementSummary = replayRetirement(report);

    return { nativeFiles, retirementFiles, nativeOffline, retirementSummary };
}

async function readInside(root, relative, maximum) {
    const file = path.join(root, relative);
    assert.equal(await realpath(file), file);
    if (maximum === 0) {
        assert.equal((await hashFile(file)).bytes, 0);
        return Buffer.alloc(0);
    }
    return readBoundedReceiptBytes(file, maximum);
}

async function selectStaged(source) {
    assert.equal(process.platform, 'darwin');
    assert.equal(process.env.GITHUB_ACTIONS, 'true');
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
    assert.equal(process.env.GITHUB_REPOSITORY, 'brucerry/embedded-linux-diagnostic-hub');
    const git = (...args) =>
        execFileSync('/usr/bin/git', ['-C', source, ...args], { encoding: 'utf8' }).trim();
    assert.equal(git('rev-parse', 'HEAD'), sourceCommit);
    assert.equal(git('rev-parse', 'HEAD^{tree}'), sourceTree);
    assert.equal(git('status', '--porcelain', '--untracked-files=no'), '');
    const { version } = json(await readInside(source, 'package.json', 65536));
    assert.equal(version, '0.6.0');
    const lane = 'darwin-' + process.arch;
    const staged = path.join(source, 'release');
    assert.equal(await realpath(staged), staged);
    const assets = [];
    for (const name of laneFiles(version, lane)) {
        const file = path.join(staged, name);
        assert.equal(await realpath(file), file);
        assert.ok((await lstat(file)).size <= (name.endsWith('.zip') ? maximumZIP : 65536));
        assets.push(await hashFile(file, name));
    }
    const byName = Object.fromEntries(assets.map((item) => [item.name, item]));
    for (const name of [macAsset(process.arch), 'download-run-macos.sh'])
        assert.equal(
            text(await readInside(staged, name + '.sha256', 8192)),
            `${byName[name].sha256}  ${name}\n`,
        );
    assert.deepEqual(
        await hashFile(path.join(source, 'public/download-run-macos.sh'), 'download-run-macos.sh'),
        byName['download-run-macos.sh'],
    );
    const manifest = json(await readInside(staged, macManifest(process.arch), 65536));
    const runtimePath = await realpath(process.execPath);
    const runtime = {
        platform: process.platform,
        arch: process.arch,
        node: process.versions.node,
        executable: runtimePath,
        osRelease: osRelease(),
        executableSHA256: (await hashFile(runtimePath)).sha256,
    };
    const {
        GITHUB_RUN_ID: runId,
        GITHUB_RUN_ATTEMPT: runAttempt,
        GITHUB_SHA: diagnosticSourceCommit,
    } = process.env;
    assert.match(diagnosticSourceCommit, /^[a-f0-9]{40}$/);
    return {
        version,
        sourceCommit,
        sourceTree,
        lane,
        runId,
        runAttempt,
        diagnosticSourceCommit,
        artifacts: assets,
        manifest,
        runtime,
    };
}

async function writeInputs(root, folder, files) {
    const refs = [];
    for (const [name, bytes] of files) {
        const relative = `${folder}/${name}`;
        const target = path.join(root, relative);
        await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
        await writeFile(target, bytes, { flag: 'wx', mode: 0o600 });
        refs.push(reference(relative, bytes));
    }
    return refs;
}

async function main() {
    const [mode, rawSource, rawOutput, rawRetirement, ...extra] = process.argv.slice(2);
    assert.ok(!extra.length && ['select', 'collect'].includes(mode));
    const source = await realpath(rawSource),
        output = await realpath(rawOutput);
    const actual = await selectStaged(source);
    const selectionPath = 'selected-inputs.json';
    if (mode === 'select') {
        assert.equal(rawRetirement, undefined);
        await writeFile(path.join(output, selectionPath), JSON.stringify(actual) + '\n', {
            flag: 'wx',
            mode: 0o600,
        });
        return;
    }
    const selection = await readInside(output, selectionPath, 65536);
    assert.deepEqual(
        json(selection),
        actual,
        'The staged artifacts or runtime changed during native observation.',
    );
    const native = await realpath(path.join(source, 'validation/macos-installer'));
    const retirement = await realpath(rawRetirement);
    const checked = await verifyMacInstallerReviewInputs(actual, {
        native: (file, max) => readInside(native, file, max),
        retirement: (file, max) => readInside(retirement, file, max),
    });
    const nativeRefs = await writeInputs(output, 'native', checked.nativeFiles);
    const retirementRefs = await writeInputs(
        output,
        'independent-retirement',
        checked.retirementFiles,
    );
    const review = {
        schemaVersion: 1,
        kind: 'macos-installer-review-input',
        status: 'pending-independent-review',
        ...context(actual),
        runtime: actual.runtime,
        artifacts: actual.artifacts,
        releaseAcceptance: false,
        selection: reference(selectionPath, selection),
        native: nativeRefs,
        separateOfflineProcessRetirement: retirementRefs,
        directChildOfflineObservation: checked.nativeOffline,
        retirement: checked.retirementSummary,
    };
    await writeFile(
        path.join(output, 'macos-installer-review-input.json'),
        JSON.stringify(review) + '\n',
        { flag: 'wx', mode: 0o600 },
    );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
    await main();
