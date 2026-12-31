import assert from 'node:assert/strict';
import { realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readBoundedReceiptBytes } from '../lib/bounded-receipt-json.mjs';
import { inspectInstallerCaseObservation } from '../lib/installer-lifecycle-evidence.mjs';
import {
    interruptedRepairCase,
    readMacInterruptedRepair,
} from '../lib/macos-interrupted-repair-evidence.mjs';
import {
    MAC_OFFLINE_PROCESS_OBSERVATION,
    readMacOfflineProcessObservation,
    readMacOfflineRecords,
} from '../lib/macos-offline-lifecycle.mjs';
import { digest, hashFile, installerCases, laneFiles } from '../lib/staged-artifact-gate.mjs';

const root = await realpath('macos-raw-readback');
function contained(relative) {
    assert.match(relative, /^[a-zA-Z0-9_.\-/]+$/);
    assert.ok(!relative.startsWith('/') && !relative.split('/').includes('..'));
    assert.equal(relative, path.posix.normalize(relative));
    return path.join(root, relative);
}
async function read(relative, cap = 128 * 1024) {
    const file = contained(relative);
    assert.equal(await realpath(file), file);
    return readBoundedReceiptBytes(file, cap);
}
async function json(relative) {
    return JSON.parse(await read(relative));
}
const binding = await json('original-stage.json');
const { version, sourceCommit, sourceTree, lane, runId, runAttempt } = binding;
assert.equal(sourceCommit, process.env.SOURCE);
assert.equal(sourceTree, process.env.TREE);
assert.equal(lane, 'darwin-' + process.arch);
const artifacts = await Promise.all(
    laneFiles(version, lane).map((name) => hashFile(path.join('shipping-input', name), name)),
);
const expected = {
    version,
    sourceCommit,
    sourceTree,
    lane,
    runId,
    runAttempt,
    artifacts,
    observerCommit: sourceCommit,
};
const hosted = await json('hosted-installer-observation.json');
for (const key of [
    'version',
    'sourceCommit',
    'sourceTree',
    'lane',
    'runId',
    'runAttempt',
    'artifacts',
])
    assert.deepEqual(hosted[key], expected[key]);
assert.equal(hosted.status, 'verified');
assert.equal(hosted.releaseAcceptance, false);
for (const row of hosted.retained) {
    const file = contained(row.path);
    assert.equal(await realpath(file), file);
    assert.deepEqual(await hashFile(file, row.path), {
        name: row.path,
        bytes: row.bytes,
        sha256: row.sha256,
    });
}
const stages = await json('evidence/stages.json');
assert.deepEqual(stages.context, { version, sourceCommit, sourceTree });
const nativeCases = stages.nativeActionResults.cases;
assert.deepEqual(nativeCases.map(({ id }) => id).sort(), installerCases(lane).sort());
assert.ok(nativeCases.every(({ status }) => status === 'verified'));

const offlineId = 'macos-bundle:offline-launch';
const offlineFile = 'cases/macos-bundle/offline-launch.json';
const offlineBytes = await read(offlineFile);
const offline = JSON.parse(offlineBytes);
const lifecycleEvidence = {
    path: offlineFile,
    bytes: offlineBytes.length,
    sha256: digest(offlineBytes),
};
assert.ok(offlineBytes.equals(Buffer.from(JSON.stringify(offline) + '\n')));
assert.deepEqual(
    hosted.retained.filter((row) => row.path === offlineFile),
    [lifecycleEvidence],
);
const processBytes = await read(MAC_OFFLINE_PROCESS_OBSERVATION);
const processRef = {
    path: MAC_OFFLINE_PROCESS_OBSERVATION,
    bytes: processBytes.length,
    sha256: digest(processBytes),
};
const offlineCase = {
    id: offlineId,
    lifecycleEvidence,
    evidence: [...hosted.retained, processRef],
};
inspectInstallerCaseObservation(offline, offlineCase, expected);
await readMacOfflineRecords(offline.observation, read);
const processReadback = await readMacOfflineProcessObservation(
    offline,
    offlineCase,
    expected,
    read,
);

const interruption = await json('interrupted-recovery/native-activation-readback.json');
for (const key of [
    'version',
    'sourceCommit',
    'sourceTree',
    'lane',
    'runId',
    'runAttempt',
    'artifacts',
])
    assert.deepEqual(interruption[key], expected[key]);
const interruptionPath = 'cases/macos-bundle/interrupted-recovery.json';
const interruptionBytes = await read(interruptionPath);
assert.deepEqual(interruption.lifecycleEvidence, {
    path: interruptionPath,
    bytes: interruptionBytes.length,
    sha256: digest(interruptionBytes),
});
const recovery = JSON.parse(interruptionBytes);
assert.ok(interruptionBytes.equals(Buffer.from(JSON.stringify(recovery) + '\n')));
const recoveryCase = { id: interruptedRepairCase, evidence: Object.values(interruption.records) };
inspectInstallerCaseObservation(recovery, recoveryCase, expected);
const recoveryReadback = await readMacInterruptedRepair(
    recovery.observation,
    recoveryCase,
    expected,
    read,
);
await writeFile(
    path.join(root, 'replayed-native-cases.json'),
    JSON.stringify({
        ...binding,
        nativeCases: nativeCases.length,
        processReadback,
        recoveryReadback,
        releaseAcceptance: false,
    }) + '\n',
    { flag: 'wx', mode: 0o600 },
);
