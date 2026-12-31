import assert from 'node:assert/strict';
import path from 'node:path';
import { macAsset, macManifest, macV052Launcher, validateMacManifest } from './macos-release.mjs';
import { checkRetainedMacInstallerActions } from './macos-installer-actions.mjs';
import { validateMacInstalledPayloadSample } from './macos-payload-identity.mjs';
import {
    MAC_OFFLINE_PROCESS_OBSERVATION,
    inspectMacOfflineDirectChild,
    inspectMacOfflineSnapshots,
    replayMacProcessLineage,
} from './macos-offline-lifecycle.mjs';
import { interruptedRepairRecords } from './macos-interrupted-repair-evidence.mjs';
import { reviewSubject, canonicalRecord } from './release-review.mjs';
import { compareInstallerFields, parseRecord } from './installer-proof.mjs';

const prior = {
    arm64: [
        '4de352d3b2fbef11ccb1a347dbc40478ea6b5ca9dfde02626e8f3b8139d3bef3',
        '720c5dded19945d1b81f0b83378c1b3ae10a5034b1dec8050df2de613bcb9deb',
    ],
    x64: [
        '9511bcba6e49281f6b42fb92cb8d814e1d5374c842be5906b10db1ad0424efe9',
        'c10dd6af3651e6e6717d0f0ffc1dc620321a21fdf58dcd3602ca78b9d88788e8',
    ],
};
const launchCount = [0, 1, 1, 1, 1, 1, 2, 0, 1];
const sampleCount = [1, 1, 1, 2, 1, 2, 2, 1, 1];
const helperLog = 'evidence/helper-streams.json';
const emptySHA = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const helperStatus = [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0];
const samplePath = (name, n) => name + '/evidence/installed-payload-' + n + '.json';

/** Preserve real pipe data in a single ordered stream log. Empty streams occur naturally.
 * Equal before/after stock payloads are kept once, with both independently recorded file hashes. */
export async function macRawReader(read) {
    const terminal = parseRecord(await read('evidence/terminal-index.json', 327680));
    assert.equal(terminal.rows.length, 26);
    const streams = {};
    for (let i = 0; i < 18; i++)
        for (const part of ['stdout', 'stderr']) {
            const file = 'child-' + i + '.' + part;
            const ref = terminal.rows[i].streams[part];
            assert.equal(ref.path, file);
            const bytes = ref.bytes === 0 ? Buffer.alloc(0) : await read('evidence/' + file, 65536);
            streams[file] = bytes.toString('base64');
        }
    for (const name of ['repair', 'interrupted-recovery', 'profile-report-preservation'])
        assert.deepEqual(
            await read(samplePath(name, 2), 8192),
            await read(samplePath(name, 1), 8192),
            'Reinstallation must restore the complete stock payload.',
        );
    return async (file, cap) => (file === helperLog ? canonicalRecord(streams) : read(file, cap));
}

export async function macInstallerProof({ expected, raw, json, complete, required, files }) {
    const { version, sourceCommit, sourceTree, lane, artifacts } = expected;
    const arch = lane.slice(7);
    assert.ok(Object.hasOwn(prior, arch));
    const pkg = artifacts.find((a) => a.name === macAsset(arch));
    const info = artifacts.find((a) => a.name === macManifest(arch));
    const helper = artifacts.find((a) => a.name === 'download-run-macos.sh');
    const [install, offline] = required;
    const report = await json(install, 'hosted-installer-observation.json');
    compareInstallerFields(report, expected);
    assert.equal(report.kind, 'macos-hosted-installer-observation');
    assert.equal(report.status, 'verified');
    assert.equal(report.releaseAcceptance, false);
    assert.deepEqual(report.artifacts, artifacts);
    assert.equal(report.priorArchive, prior[arch][0]);
    assert.equal(report.priorCommit, macV052Launcher.sourceCommit);
    assert.equal(report.priorVersion, macV052Launcher.version);
    const refs = new Map(report.retained.map((ref) => [ref.path, ref]));
    assert.equal(refs.size, report.retained.length);
    function match(file, bytes) {
        const ref = refs.get(file);
        assert.deepEqual(
            ref,
            { path: file, ...reviewSubject(bytes) },
            'Original Mac producer input changed: ' + file,
        );
        refs.delete(file);
    }
    async function retained(id, file, limit) {
        const bytes = await raw(id, file, limit);
        match(file, bytes);
        return parseRecord(bytes);
    }
    const admission = await retained(install, 'evidence/admission.json', 65536);
    const stages = await retained(install, 'evidence/stages.json', 65536);
    const terminal = await retained(install, 'evidence/terminal-index.json', 327680);
    const observation = await retained(install, 'evidence/observation.json', 65536);
    const join = await json(install, 'evidence/adapter-join.json', 4096);
    compareInstallerFields({ ...join, version }, expected);
    assert.equal(join.kind, 'macos-native-adapter-join');
    assert.ok(Number.isSafeInteger(join.pid) && join.pid > 1);
    assert.equal(join.launched, 8);
    assert.equal(join.exitCode, 0);
    assert.equal(join.signal, null);
    assert.equal(admission.operation, 'macos-native-installer-lifecycle');
    assert.match(admission.nonce, /^[a-f0-9]{32}$/);
    assert.equal(
        path.posix.basename(admission.root),
        'diagnostic-hub-v060-macos-native-run-' + admission.nonce,
    );
    assert.equal(admission.current.zipSHA256, pkg.sha256);
    assert.equal(admission.current.zipBytes, pkg.bytes);
    assert.equal(admission.current.infoSHA256, info.sha256);
    assert.equal(admission.prior.zipSHA256, prior[arch][0]);
    assert.equal(admission.prior.infoSHA256, prior[arch][1]);
    const node = admission.pins.find((p) => p.role === 'node');
    assert.equal(stages.runtime.executable, node.path);
    assert.equal(stages.runtime.executableSHA256, node.sha256);
    assert.equal(admission.pins.find((p) => p.role === 'helper').sha256, helper.sha256);
    assert.deepEqual(stages.context, { version, sourceCommit, sourceTree });
    assert.deepEqual(stages.artifacts, artifacts);
    assert.deepEqual(observation.artifacts, artifacts);
    assert.deepEqual(observation.runtime, stages.runtime);
    assert.equal(observation.lane, lane);
    assert.equal(stages.scope, 'macos-installer-actions');
    const shipping = await retained(offline, 'evidence/' + info.name, 65536);
    assert.deepEqual(reviewSubject(files.get('evidence/' + info.name)), {
        bytes: info.bytes,
        sha256: info.sha256,
    });
    validateMacManifest(shipping, { arch, version, commit: sourceCommit, sha256: pkg.sha256 });
    assert.ok(shipping.payloadIdentity);
    const actions = stages.nativeActionResults;
    assert.equal(actions.executionScope, 'native');
    assert.equal(actions.status, 'verified');
    const previous = {
        version: macV052Launcher.version,
        sourceCommit: macV052Launcher.sourceCommit,
        zipSHA256: prior[arch][0],
        asarSHA256: '64849e14dd4156e561c4f20335e9d0ca82e26177446ce5bce973b2afed7bbf7f',
    };
    await checkRetainedMacInstallerActions(actions, {
        lane,
        fixtureParent: admission.root,
        bundleIdentifier: shipping.bundleIdentifier,
        current: {
            zipPath: admission.current.zip,
            version,
            sourceCommit,
            zipSHA256: pkg.sha256,
            asarSHA256: shipping.asarSHA256,
        },
        previous: { zipPath: admission.prior.zip, ...previous },
    });
    assert.equal(terminal.capturedRows, 26);
    assert.equal(terminal.rows.length, 26);
    assert.ok(terminal.capturedBytes <= 327680);
    const streams = await json(install, helperLog, 512 * 1024);
    assert.equal(Object.keys(streams).length, 36);
    for (const [index, exit] of helperStatus.entries()) {
        const row = terminal.rows[index];
        assert.equal(row.index, index);
        assert.equal(row.kind, 'fixed-child');
        assert.equal(row.exitCode, exit);
        assert.equal(row.signal, null);
        for (const k of ['exitObserved', 'closeObserved', 'stdoutEOF', 'stderrEOF'])
            assert.equal(row[k], true);
        for (const k of ['stdout', 'stderr']) {
            const file = 'child-' + index + '.' + k;
            const bytes = Buffer.from(streams[file], 'base64');
            assert.equal(bytes.toString('base64'), streams[file]);
            assert.ok(bytes.length <= 65536);
            const stamp = bytes.length ? reviewSubject(bytes) : { bytes: 0, sha256: emptySHA };
            assert.deepEqual(row.streams[k], { path: file, ...stamp });
            const captured = 'evidence/' + file;
            assert.deepEqual(refs.get(captured), { path: captured, ...stamp });
            refs.delete(captured);
            if (k === 'stderr' && index === 6)
                assert.equal(
                    bytes.toString(),
                    'Diagnostic Hub: Quit Diagnostic Hub before installing or updating.\n',
                );
            if (k === 'stderr' && index === 12)
                assert.match(
                    bytes.toString(),
                    /launch refused and the prior application state was restored/,
                );
        }
    }
    let appIndex = 0;
    const identities = new Set();
    for (const [index, id] of required.entries()) {
        const name = id.split(':')[1],
            current = actions.cases[index];
        assert.equal(current.id, id);
        assert.equal(current.status, 'verified');
        assert.ok(current.actions.every((action) => action.returned === true));
        const sample = await retained(id, samplePath(name, 1), 8192);
        validateMacInstalledPayloadSample(sample, {
            caseId: id,
            version,
            sourceCommit,
            sourceTree,
            archive: pkg,
            payloadIdentity: shipping.payloadIdentity,
        });
        if (sampleCount[index] === 2) match(samplePath(name, 2), files.get(samplePath(name, 1)));
        for (let n = 1; n <= launchCount[index]; n++) {
            const prefix = name + '/evidence/app-' + n;
            const prequit = await retained(id, prefix + '-prequit.json', 8192);
            const closed = await retained(id, prefix + '-closure.json', 8192);
            const legacy = name === 'update-distinct-version';
            inspectMacOfflineDirectChild(
                { kind: 'macos-owned-offline-launch/v1', prequit, closed },
                { version: legacy ? previous.version : version },
            );
            inspectMacOfflineSnapshots(prequit.closure, closed.closure);
            const app = terminal.rows[18 + appIndex];
            assert.equal(app.index, appIndex++);
            assert.equal(app.kind, 'owned-application');
            assert.deepEqual(app.closure, closed.closure);
            const base = admission.root + '/' + name;
            const target = base + '/Applications/Diagnostic Hub.app/Contents/';
            assert.equal(prequit.identity.asar, target + 'Resources/app.asar');
            assert.equal(prequit.identity.profile, base + '/profile');
            assert.equal(prequit.closure.launch.executable, target + 'MacOS/Diagnostic Hub');
            assert.equal(prequit.ownerId, [admission.nonce, id, n, prequit.identity.pid].join(':'));
            const event = await json(
                id,
                id === offline ? MAC_OFFLINE_PROCESS_OBSERVATION : prefix + '-lineage.json',
            );
            for (const key of ['sourceCommit', 'sourceTree', 'lane', 'runId', 'runAttempt'])
                assert.equal(event[key], expected[key]);
            assert.equal(event.schemaVersion, 3);
            assert.equal(event.observerCommit, sourceCommit);
            assert.equal(event.caseId, id);
            assert.equal(event.app.driver.pid, join.pid);
            assert.equal(event.app.root.pid, prequit.identity.pid);
            const identity = JSON.stringify(event.app.root);
            assert.ok(!identities.has(identity));
            identities.add(identity);
            if (id !== offline) {
                assert.equal(event.kind, 'macos-owned-process-lineage');
                assert.equal(event.ordinal, n);
                assert.equal(event.executable, prequit.closure.launch.executable);
                assert.equal(event.ownerId, prequit.ownerId);
            }
            assert.equal(
                event.app.installedAsar.sha256,
                legacy ? previous.asarSHA256 : shipping.asarSHA256,
            );
            if (!legacy)
                assert.equal(
                    event.app.installedExecutable.sha256,
                    shipping.payloadIdentity.executableSHA256,
                );
            for (const file of [event.app.installedAsar, event.app.installedExecutable]) {
                assert.match(file.sha256, /^[a-f0-9]{64}$/);
                assert.ok(Number.isSafeInteger(file.bytes) && file.bytes > 0);
            }
            replayMacProcessLineage(event);
            if (
                name === 'busy-refusal' ||
                name === 'offline-launch' ||
                (name === 'profile-report-preservation' && n === 2)
            ) {
                assert.equal(
                    current.actions.find((a) => a.method === 'launchOwned').facts.id,
                    prequit.ownerId,
                );
                assert.equal(
                    current.actions.find((a) => a.method === 'quitOwned').facts.ownerId,
                    closed.ownerId,
                );
            }
        }
        const command = ['python3', '-I', '-B', 'scripts/ci/observe-macos-installer-processes.py'];
        const envelope = 'cases/' + id.replace(':', '/') + '.json';
        if (id === offline) {
            const record = await retained(id, envelope, 128 * 1024);
            assert.equal(record.observation.kind, 'macos-owned-offline-launch/v2');
            complete(id, command, record.observation);
        } else if (name === 'interrupted-recovery') {
            assert.equal(current.interruptionScope, 'native-activation-launch-refusal');
            const record = await json(id, envelope);
            assert.equal(record.observation.kind, 'macos-native-interrupted-repair/v1');
            for (const { file, maximum } of Object.values(interruptedRepairRecords(lane)))
                await raw(id, file, maximum);
            complete(
                id,
                ['python3', '-I', '-B', 'scripts/ci/macos-hard-interruption.py'],
                record.observation,
            );
        } else {
            complete(id, command, {
                kind: 'macos-native-action/v1',
                action: current,
                installedPayload: sample,
            });
        }
    }
    assert.equal(refs.size, 0, 'Unconsumed Mac owner or raw file.');
    assert.equal(appIndex, join.launched);
    return stages.runtime;
}
