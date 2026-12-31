import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { MAC_ARCHES, macAsset, macManifest, validateMacManifest } from './macos-release.mjs';

export const interruptedRepairCase = 'macos-bundle:interrupted-recovery';
export const interruptedRepairKind = 'macos-native-interrupted-repair/v1';
const prefix = 'interrupted-recovery/native-activation/';
const logLimit = 32 * 1024;
const hashPattern = /^[a-f0-9]{64}$/;
const stamp = (bytes) => ({
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
});

function keys(value, expected) {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value));
    assert.deepEqual(Object.keys(value).sort(), [...expected].sort());
}

export function interruptedRepairRecords(lane) {
    const arch = lane.slice('darwin-'.length);
    assert.ok(lane === 'darwin-' + arch && MAC_ARCHES.includes(arch));
    return {
        report: { file: prefix + 'result.json', maximum: 64 * 1024 },
        pending: { file: prefix + 'pending-native-record.bin', maximum: 1024 },
        manifest: { file: prefix + macManifest(arch), maximum: 64 * 1024 },
        initialLog: { file: prefix + 'baseline.pty.log', maximum: logLimit },
        interruptedLog: { file: prefix + 'repair.pty.log', maximum: logLimit },
        recoveredLog: { file: prefix + 'restart.pty.log', maximum: logLimit },
    };
}

export function inspectMacInterruptedRepair(observation, item, expected) {
    assert.equal(item.id, interruptedRepairCase);
    keys(observation, ['kind', 'records']);
    assert.equal(observation.kind, interruptedRepairKind);
    const roles = interruptedRepairRecords(expected.lane);
    keys(observation.records, Object.keys(roles));
    for (const [role, { file, maximum }] of Object.entries(roles)) {
        const record = observation.records[role];
        keys(record, ['path', 'bytes', 'sha256']);
        assert.equal(record.path, file);
        assert.ok(
            Number.isSafeInteger(record.bytes) && record.bytes > 0 && record.bytes <= maximum,
        );
        assert.match(record.sha256, hashPattern);
        assert.deepEqual(
            item.evidence.filter((entry) => entry.path === file),
            [record],
        );
    }
    return 'macos-native-interrupted-repair-case-consistent';
}

function parseJSON(bytes) {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    const value = JSON.parse(text);
    const compact = JSON.stringify(value);
    assert.ok([compact, compact + '\n', JSON.stringify(value, null, 2) + '\n'].includes(text));
    return value;
}

function fileStamp(record) {
    keys(record, ['bytes', 'sha256']);
    assert.ok(Number.isSafeInteger(record.bytes) && record.bytes > 0);
    assert.match(record.sha256, hashPattern);
    return record;
}

function artifact(expected, name) {
    const found = expected.artifacts.filter((item) => item.name === name);
    assert.equal(found.length, 1, 'Require an exact staged artifact for ' + name);
    const [{ bytes, sha256 }] = found;
    return fileStamp({ bytes, sha256 });
}

function filesystemIdentity(value) {
    assert.ok(Array.isArray(value) && value.length === 2);
    for (const field of value) assert.match(field, /^[1-9][0-9]{0,19}$/);
    return value.map(BigInt);
}

function bundle(value, manifest) {
    keys(value, ['identity', 'files']);
    filesystemIdentity(value.identity);
    const files = ['infoPlist', 'mainExecutable', 'appAsar', 'nativeActivator'];
    keys(value.files, files);
    for (const file of files) fileStamp(value.files[file]);
    assert.equal(value.files.mainExecutable.sha256, manifest.payloadIdentity.executableSHA256);
    assert.equal(value.files.appAsar.sha256, manifest.asarSHA256);
}

function validPID(pid) {
    assert.ok(Number.isSafeInteger(pid) && pid > 1 && pid <= 2 ** 31 - 1);
    return pid;
}

function normalExit(exit) {
    keys(exit, ['waitStatus', 'processGroup', 'ownedProcessGroupRetired']);
    assert.equal(exit.waitStatus, 0);
    assert.equal(exit.ownedProcessGroupRetired, true);
    return validPID(exit.processGroup);
}

export async function readMacInterruptedRepair(observation, item, expected, readBytes) {
    inspectMacInterruptedRepair(observation, item, expected);
    const roles = interruptedRepairRecords(expected.lane);
    const raw = {};
    for (const [role, { file, maximum }] of Object.entries(roles)) {
        const { bytes, sha256 } = observation.records[role];
        raw[role] = await readBytes(file, maximum);
        assert.ok(Buffer.isBuffer(raw[role]) && raw[role].length <= maximum);
        assert.deepEqual(stamp(raw[role]), { bytes, sha256 });
    }
    const report = parseJSON(raw.report);
    const arch = expected.lane.slice('darwin-'.length);
    const archiveName = macAsset(arch);
    const manifestName = macManifest(arch);
    assert.equal(report.schemaVersion, 2);
    assert.equal(report.kind, 'macos-stock-native-sigkill-repair-recovery');
    assert.equal(report.releaseAcceptance, false);
    assert.equal(report.candidateCommit, expected.sourceCommit);
    assert.equal(report.candidateTree, expected.sourceTree);
    assert.equal(report.runId, expected.runId);
    assert.equal(report.runAttempt, expected.runAttempt);
    assert.equal(report.architecture, arch);
    assert.equal(report.phase, 'completed');
    assert.equal(report.status, 'recovered');
    assert.deepEqual(report.offlineReleaseMetadataFixture, {
        tag_name: 'v' + expected.version,
        target_commitish: expected.sourceCommit,
        draft: false,
    });
    const archive = artifact(expected, archiveName);
    assert.deepEqual(stamp(raw.manifest), artifact(expected, manifestName));
    for (const name of [archiveName, manifestName, 'download-run-macos.sh'])
        assert.deepEqual(report.package[name], artifact(expected, name));
    const manifest = validateMacManifest(parseJSON(raw.manifest), {
        arch,
        version: expected.version,
        commit: expected.sourceCommit,
        sha256: archive.sha256,
    });

    const before = report.beforeSignal;
    const restart = report.restart;
    bundle(report.originalActive, manifest);
    bundle(before.active, manifest);
    bundle(restart.newActive, manifest);
    assert.deepEqual(before, report.afterSignal, 'Repair state changed after SIGKILL.');
    assert.deepEqual(before.inactive, report.originalActive);
    assert.deepEqual(before.active.files, before.inactive.files);
    assert.notDeepEqual(before.active.identity, before.inactive.identity);
    assert.deepEqual(restart.newActive.files, before.active.files);
    assert.notDeepEqual(restart.newActive.identity, before.active.identity);
    assert.deepEqual(restart.lock, before.lock);
    filesystemIdentity(before.lock.state);
    filesystemIdentity(before.lock.lock);
    assert.deepEqual(before.pendingRecord, stamp(raw.pending));
    assert.match(before.stage, /^\.DiagnosticHub-stage\.[a-zA-Z0-9]{8}$/);
    const fields = [
        1n,
        ...[
            before.directoryIdentity,
            before.stageIdentity,
            before.extractedIdentity,
            before.inactive.identity,
            before.active.identity,
        ].flatMap(filesystemIdentity),
    ];
    const leaf = Buffer.from(before.stage + '\0', 'ascii');
    const pending = Buffer.alloc(Math.ceil((fields.length * 8 + leaf.length) / 8) * 8);
    for (const [index, value] of fields.entries()) pending.writeBigUInt64LE(value, index * 8);
    leaf.copy(pending, fields.length * 8);
    assert.deepEqual(raw.pending, pending, 'Pending transaction does not bind the observed swap.');

    const cut = report.signal;
    const pids = [
        normalExit(report.baselineExit),
        normalExit(restart.termination),
        validPID(cut.pid),
        validPID(cut.activatorPid),
        validPID(cut.launchFixturePid),
    ];
    assert.equal(new Set(pids).size, pids.length);
    assert.equal(cut.processGroup, cut.pid);
    assert.equal(cut.session, cut.pid);
    assert.equal(cut.waitStatus, 9);
    assert.equal(cut.terminatingSignal, 9);
    assert.equal(cut.ownedProcessGroupRetired, true);
    assert.deepEqual(cut.activatorExecutable, before.active.files.nativeActivator);
    assert.equal(restart.reviewAction, 'Repair');
    assert.equal(restart.interruptedStageRetired, true);
    assert.deepEqual(fileStamp(restart.profileFixture), fileStamp(report.profileBefore));
    assert.ok(raw.initialLog.includes('Install [i]'));
    assert.ok(raw.interruptedLog.includes('Repair and open [o]'));
    assert.ok(raw.recoveredLog.includes('Repair [i]'));
    for (const log of [raw.initialLog, raw.recoveredLog]) {
        assert.ok(log.includes(`Installed Diagnostic Hub ${expected.version}`));
        assert.ok(log.includes('No launch requested.'));
    }
    assert.ok(raw.recoveredLog.includes('Recovered an interrupted installation stage.'));
    return { status: 'macos-native-interrupted-repair-replayed', releaseAcceptance: false };
}
