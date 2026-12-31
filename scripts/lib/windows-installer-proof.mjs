import assert from 'node:assert/strict';
import path from 'node:path';
import { parseRecord } from './installer-proof.mjs';
import { reviewSubject } from './release-review.mjs';
import { verifySavedData } from './linux-installer-proof.mjs';
import { parseGitHubMetadataJSON } from './github-metadata-json.mjs';
import { WINDOWS_SETUP_ASSET, windowsSetupInfoName } from './windows-setup-release.mjs';
import {
    WINDOWS_DISTINCT_UPDATE_CASE,
    WINDOWS_DISTINCT_UPDATE_KIND,
    windowsDistinctUpdateReference,
} from './windows-distinct-update-evidence.mjs';

const hash = /^[\da-f]{64}$/,
    uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const positive = /^[1-9]\d{0,24}$/;
const sources = {
    protectedPair: 'protected-pair.json',
    nativeUpdate: 'native-update.json',
    setupInfo: 'setup-info.json',
};
const outcomes = {
    busy: [
        'public-window-observed',
        'busy-repair-dispatched',
        'busy-refusal-observed',
        'busy-modal-acknowledged',
        'public-exit-zero',
        'busy-postimage-unchanged',
    ],
    repair: [
        'repair-dispatched',
        'repair-finish-exit-zero',
        'repair-payload-profile-integrations-verified',
    ],
    recovery: [
        'interrupt-repair-dispatched',
        'interrupted-owned-job-retired',
        'recovery-review-observed',
        'recovery-dispatched',
        'recovery-finish-exit-zero',
        'recovery-exact-payload-profile-integrations-verified',
    ],
    remove: [
        'uninstaller-owned-copy-verified',
        'uninstall-confirmed',
        'uninstall-finish-exit-zero',
        'owned-remove-profile-and-unrelated-integrations-verified',
    ],
};
const names = {
    busy: 'busy-refusal',
    repair: 'repair',
    remove: 'remove',
    recovery: 'interrupted-recovery',
};
const id = (key) => 'windows-nsis:' + key;
export function windowsRawReader(read) {
    return (file, maximum) => {
        const update = /^cases\/windows-nsis\/update-distinct-version\/([a-zA-Z]+)\.json$/.exec(
            file,
        );
        if (update) {
            assert.ok(Object.hasOwn(sources, update[1]));
            return read('update/' + sources[update[1]], maximum);
        }
        assert.match(file, /^windows\/(update|busy|repair|recovery|remove)\//);
        return read(file.slice(8), maximum);
    };
}
function bytes({ bytes, sha256 }) {
    assert.ok(Number.isSafeInteger(bytes) && bytes > 0);
    assert.match(sha256, hash);
    return { bytes, sha256 };
}
function job(row) {
    assert.ok(Number.isSafeInteger(row.controller) && row.controller > 0);
    assert.match(row.birth, /^[1-9]\d{16,18}$/);
    assert.ok(Number.isSafeInteger(row.processes) && row.processes >= 3);
    assert.equal(row.active, 0);
}
function only(lines, prefix) {
    const values = lines.filter((x) => x.startsWith(prefix));
    assert.equal(values.length, 1, 'Expected one ' + prefix);
    return values[0].slice(prefix.length);
}
function inspectExpected(row, expected) {
    for (const key of ['runId', 'runAttempt', 'sourceCommit', 'sourceTree'])
        assert.equal(row[key], expected[key]);
}
function readSession(raw, witness, context, expected, setup, pair) {
    const lines = new TextDecoder('utf8', { fatal: true })
        .decode(raw)
        .split(/\r?\n/)
        .filter(Boolean);
    assert.ok(lines.length < 4096 && lines.every((x) => x.length <= 6000 && !x.includes('\0')));
    const readValue = (prefix) => parseRecord(Buffer.from(only(lines, prefix + ' ')));
    const native = readValue('HUB_INSTALLER_RECORD'),
        initial = readValue('HUB_ASSISTED_SETUP_DIAGNOSTIC');
    assert.equal(native.witness, witness);
    for (const row of [native, initial]) {
        assert.equal(row.commit, expected.sourceCommit);
        assert.equal(row.tree, expected.sourceTree);
        assert.equal(row.run, expected.runId);
        assert.equal(row.version, expected.version);
    }
    const { installedState: s, outcome: o } = native;
    assert.match(s.id, uuid);
    assert.match(s.transaction, uuid);
    assert.deepEqual(s.setup, bytes(setup));
    assert.equal(initial.setupSha, setup.sha256);
    assert.equal(s.payloadManifest, pair.successor.payloadSHA256);
    assert.equal(initial.payloadManifestSha, s.payloadManifest);
    assert.equal(initial.installedManifestSha, s.payloadIdentity.manifest);
    assert.equal(initial.payloadMembers, pair.successor.payloadMembers + 2);
    for (const key of [
        'reviewObserved',
        'normalSetupExit',
        'startMenuVerified',
        'hkcuVerified',
        'nativeHKCUVerified',
        'missingHKCUVerified',
        'dedicatedProfileDeclared',
    ])
        assert.equal(initial[key], true);
    assert.equal(initial.applicationLaunched, false);
    assert.equal(initial.releaseAcceptance, false);
    for (const key of ['manifest', 'owner', 'record']) assert.match(s.payloadIdentity[key], hash);
    for (const key of ['exe', 'asar'])
        assert.equal(bytes(s.payloadIdentity[key]).sha256, pair.successor[key + 'SHA256']);
    assert.match(s.registration, hash);
    bytes(s.menu);
    assert.ok(Number.isSafeInteger(s.setupProcess.pid) && s.setupProcess.pid > 0);
    assert.match(s.setupProcess.birth, positive);
    assert.equal(s.setupProcess.exitCode, 0);
    assert.deepEqual(s.callbacks, ['review-leave', 'install-worker-ok', 'finish-leave']);
    assert.deepEqual(s.observer, bytes(context.observer.nodeExecutable));
    assert.equal(only(lines, 'HUB_ASSISTED_SETUP_HOST_EXIT '), 'code=0 streamsClosed=1');
    const match = /^controller=(\d+) birth=(\d+) processes=(\d+) active=(\d+)$/.exec(
        only(lines, 'HUB_INSTALLER_JOB '),
    );
    assert.ok(match);
    const tree = {
        controller: Number(match[1]),
        birth: match[2],
        processes: Number(match[3]),
        active: Number(match[4]),
    };
    job(tree);
    assert.equal(lines.at(-2), 'HUB_INSTALLER_JOB ' + match[0]);
    assert.equal(lines.at(-1), 'HUB_INSTALLER_ACCOUNT removed');
    assert.deepEqual(
        lines.filter(
            (x) =>
                x.startsWith('HUB_WINDOWS_MAINTENANCE ') &&
                !x.startsWith('HUB_WINDOWS_MAINTENANCE busy-wizard-'),
        ),
        outcomes[witness].map((x) => 'HUB_WINDOWS_MAINTENANCE ' + x),
    );
    if (witness === 'busy') {
        assert.match(only(lines, 'HUB_WINDOWS_BUSY_WIZARD_EXIT '), /^code=[12]$/);
        assert.match(
            only(lines, 'HUB_WINDOWS_BUSY_CONTROL '),
            /^id=-?\d+ owner=verified thread=verified$/,
        );
        assert.equal(
            lines.filter((x) =>
                /^HUB_WINDOWS_MAINTENANCE busy-wizard-(close-control|cancel-control|window-close)$/.test(
                    x,
                ),
            ).length,
            1,
        );
        assert.deepEqual(o.postimage, s.payloadIdentity);
        assert.deepEqual(o.menu, s.menu);
    } else {
        const preserved = o.preservation;
        for (const scope of ['marker', 'saved']) {
            const before = preserved[scope + 'Before'];
            assert.equal(before.length, 2);
            before.forEach(bytes);
            assert.deepEqual(before, preserved[scope + 'After']);
        }
    }
    if (witness !== 'remove') {
        assert.equal(s.registration, o.registration);
        for (const role of ['record', 'manifest', 'exe', 'asar'])
            assert.deepEqual(o.postimage[role], s.payloadIdentity[role]);
        assert.match(o.postimage.owner, hash);
    }
    if (witness === 'repair') {
        assert.match(o.transaction, uuid);
        assert.notEqual(o.transaction, s.transaction);
        assert.equal(o.missingAtRepair, true);
        assert.equal(o.damagedMember, 'fr.pak');
        assert.deepEqual(bytes(o.before), o.repaired);
        bytes(o.menu);
    } else if (witness === 'recovery') {
        assert.equal(o.phase, 'copying');
        assert.match(o.interruptedTransaction, uuid);
        assert.equal(o.oldTransaction, s.transaction);
        assert.equal(o.restoredTransaction, s.transaction);
        assert.notEqual(o.interruptedTransaction, o.oldTransaction);
        assert.equal(o.oldDigest, s.payloadIdentity.manifest);
        assert.equal(o.candidateDigest, o.oldDigest);
        assert.match(o.checkpoint, hash);
        assert.match(o.ownerLock, hash);
        assert.ok(Number.isSafeInteger(o.workerPid) && o.workerPid > 0);
        assert.deepEqual(bytes(o.neighborBefore), o.neighborAfter);
        assert.deepEqual(o.absent, Array(5).fill(true));
    } else if (witness === 'remove') {
        assert.deepEqual(bytes(o.unrelatedBefore), o.unrelatedAfter);
        assert.deepEqual(o.absent, Array(4).fill(true));
    }
    return { initial, state: s, outcome: o, tree };
}
export async function windowsInstallerProof({ expected, raw, complete, required }) {
    const setup = expected.artifacts.find((a) => a.name === WINDOWS_SETUP_ASSET);
    const records = {},
        values = {};
    for (const role of Object.keys(sources)) {
        const file = 'cases/windows-nsis/update-distinct-version/' + role + '.json';
        const data = await raw(WINDOWS_DISTINCT_UPDATE_CASE, file);
        records[role] = windowsDistinctUpdateReference(role, data);
        assert.equal(records[role].path, file);
        values[role] = parseGitHubMetadataJSON(data);
    }
    const { protectedPair: pair, nativeUpdate: update } = values;
    assert.deepEqual(
        bytes(records.setupInfo),
        bytes(expected.artifacts.find((a) => a.name === windowsSetupInfoName(setup.name))),
    );
    inspectExpected(update, expected);
    assert.equal(update.stagedBuildRun, expected.runId);
    assert.equal(update.observerCommit, expected.sourceCommit);
    assert.match(update.stagedCarrier, positive);
    const closure = parseGitHubMetadataJSON(
        await raw(WINDOWS_DISTINCT_UPDATE_CASE, 'windows/update/job.json'),
    );
    job(closure);
    assert.equal(closure.commit, expected.sourceCommit);
    assert.equal(closure.runId, expected.runId);
    assert.equal(closure.runAttempt, expected.runAttempt);
    assert.equal(closure.carrier, update.stagedCarrier);
    const groups = {},
        identities = new Set(),
        subjects = new Set();
    let runtime;
    for (const witness of Object.keys(names)) {
        const prefix = 'windows/' + witness + '/' + witness;
        const current = id(names[witness]);
        const context = parseGitHubMetadataJSON(await raw(current, prefix + '-context.json'));
        inspectExpected(context, expected);
        assert.equal(context.witness, witness);
        assert.equal(context.carrier, update.stagedCarrier);
        const { sourceCommit, sourceTree, nodeExecutable, selectedNode, source } = context.observer;
        assert.equal(sourceCommit, expected.sourceCommit);
        assert.equal(sourceTree, expected.sourceTree);
        assert.equal(selectedNode, 'v24.22.0');
        assert.equal(nodeExecutable.platform, 'win32');
        assert.equal(nodeExecutable.arch, 'x64');
        assert.ok(path.win32.isAbsolute(nodeExecutable.path));
        assert.ok(context.osRelease.length > 0);
        for (const key of ['authority.cc', 'maintenance.cc', 'removal.cc'])
            assert.match(source['tests/hosted-windows-setup/' + key], hash);
        const observed = {
            platform: 'win32',
            arch: 'x64',
            node: selectedNode.slice(1),
            osRelease: context.osRelease,
            executable: nodeExecutable.path,
            executableSHA256: nodeExecutable.sha256,
        };
        runtime ??= observed;
        assert.equal(observed.executableSHA256, runtime.executableSHA256);
        const transcript = await raw(current, prefix + '.txt', 512 * 1024);
        const group = readSession(transcript, witness, context, expected, setup, pair);
        const { state } = group;
        assert.ok(!identities.has(state.id) && !subjects.has(state.transaction));
        identities.add(state.id);
        subjects.add(state.transaction);
        groups[witness] = { ...group, observer: observed, source: reviewSubject(transcript) };
    }
    const knownHosts = verifySavedData(
        'knownHosts',
        await raw(id('profile-report-preservation'), 'windows/repair/known-hosts.json'),
    );
    const report = verifySavedData(
        'updateReport',
        await raw(
            id('profile-report-preservation'),
            'windows/repair/saved-report.json',
            512 * 1024,
        ),
    );
    const saved = {};
    for (const witness of ['repair', 'remove', 'recovery']) {
        const retention = groups[witness].outcome.preservation;
        assert.deepEqual(retention.savedBefore[0], knownHosts);
        if (witness === 'repair') assert.deepEqual(retention.savedBefore[1], report);
        saved[witness] = retention;
    }
    const details = {
        install: Object.values(groups).map(({ state, initial, tree, observer, source }) => ({
            state,
            initial,
            tree,
            observer,
            source,
        })),
        'profile-report-preservation': saved,
        'owned-integrations': Object.values(groups).map(({ state, initial }) => ({
            owner: state.payloadIdentity.owner,
            id: state.id,
            menu: state.menu,
            registration: state.registration,
            native: initial.nativeHKCUVerified,
        })),
    };
    for (const [witness, key] of Object.entries(names))
        details[key] = { ...groups[witness], steps: outcomes[witness] };
    for (const caseId of required) {
        if (caseId === WINDOWS_DISTINCT_UPDATE_CASE)
            complete(caseId, ['pwsh', 'tests/hosted-windows-owned-update/run-owned-update.ps1'], {
                kind: WINDOWS_DISTINCT_UPDATE_KIND,
                records,
            });
        else {
            const part = caseId.split(':')[1];
            assert.ok(details[part]);
            complete(caseId, ['pwsh', 'tests/hosted-windows-setup/run.ps1', part], {
                kind: 'windows-setup-action/v1',
                caseId,
                carrier: update.stagedCarrier,
                details: details[part],
            });
        }
    }
    return runtime;
}
