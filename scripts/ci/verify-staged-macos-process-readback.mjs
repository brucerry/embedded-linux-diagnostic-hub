import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readBoundedReceiptBytes } from '../lib/bounded-receipt-json.mjs';
import { sampleMacArchive } from '../lib/macos-payload-identity.mjs';
import {
    inspectMacOfflinePayload,
    MAC_OFFLINE_PROCESS_OBSERVATION,
    readMacOfflineProcessObservation,
    readMacOfflineRecords,
} from '../lib/macos-offline-lifecycle.mjs';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const root = await realpath(process.argv[2]);
const output = path.join(root, 'validation/macos-installer');
const arch = process.env.HUB_MAC_ARCH;
assert.ok(arch === 'arm64' || arch === 'x64');
const expected = {
    sourceCommit: process.env.SOURCE_COMMIT,
    sourceTree: process.env.SOURCE_TREE,
    observerCommit: process.env.MAC_ORIGINAL_OBSERVER_COMMIT ?? process.env.GITHUB_SHA,
    runId: process.env.MAC_ORIGINAL_RUN_ID ?? process.env.GITHUB_RUN_ID,
    runAttempt: process.env.MAC_ORIGINAL_RUN_ATTEMPT ?? process.env.GITHUB_RUN_ATTEMPT,
    lane: 'darwin-' + arch,
    version: '0.6.0',
};
async function read(relative, cap, emptyLog = false) {
    assert.equal(relative, path.posix.normalize(relative));
    assert.ok(!relative.startsWith('/') && !relative.split('/').includes('..'));
    const file = path.join(output, relative);
    assert.equal(await realpath(file), file);
    if (emptyLog) {
        const state = await lstat(file, { bigint: true });
        assert.ok(state.isFile() && state.nlink === 1n && state.size === 0n);
        return Buffer.alloc(0);
    }
    return readBoundedReceiptBytes(file, cap);
}
const report = JSON.parse(await read('hosted-installer-observation.json', 128 * 1024));
for (const key of ['sourceCommit', 'sourceTree', 'runId', 'runAttempt', 'lane'])
    assert.equal(report[key], expected[key]);
assert.equal(report.status, 'verified');
assert.equal(report.releaseAcceptance, false);
for (const record of report.retained) {
    const emptyLog = record.bytes === 0 && /^evidence\/child-\d+\.std(?:out|err)$/.test(record.path);
    const data = await read(record.path, 1024 * 1024, emptyLog);
    assert.equal(data.length, record.bytes);
    assert.equal(hash(data), record.sha256);
}
const stages = JSON.parse(await read('evidence/stages.json', 128 * 1024));
assert.equal(stages.context.sourceCommit, expected.sourceCommit);
assert.equal(stages.context.sourceTree, expected.sourceTree);
assert.equal(stages.nativeActionResults.cases.length, 9);
assert.ok(stages.nativeActionResults.cases.every((item) => item.status === 'verified'));
const caseId = 'macos-bundle:offline-launch';
const casePath = 'cases/macos-bundle/offline-launch.json';
const cases = report.retained.filter((item) => item.path === casePath);
assert.equal(cases.length, 1);
const [lifecycleEvidence] = cases;
const value = JSON.parse(await read(casePath, 128 * 1024));
const evidence = await read(MAC_OFFLINE_PROCESS_OBSERVATION, 128 * 1024);
assert.equal(JSON.parse(evidence).schemaVersion, 3);
for (const key of ['sourceCommit', 'sourceTree', 'runId', 'runAttempt', 'lane'])
    assert.equal(value[key], expected[key]);
assert.equal(value.caseId, caseId);
const asset = 'Diagnostic-Hub-macos-' + arch + '.zip';
const archive = path.join(root, 'release', asset);
assert.equal(await realpath(archive), archive);
assert.equal(value.package.name, asset);
assert.equal(value.package.bytes, (await lstat(archive)).size);
assert.equal(value.package.sha256, process.env.ARCHIVE_SHA256);
assert.deepEqual(await sampleMacArchive(archive), { bytes: value.package.bytes, sha256: value.package.sha256 });
const processObservation = { path: MAC_OFFLINE_PROCESS_OBSERVATION, bytes: evidence.length, sha256: hash(evidence) };
const item = { id: caseId, lifecycleEvidence, evidence: [...report.retained, processObservation] };
inspectMacOfflinePayload(value.observation, item, { ...expected, artifacts: report.artifacts });
await readMacOfflineRecords(value.observation, read);
const result = await readMacOfflineProcessObservation(value, item, expected, read);
await writeFile(path.join(output, 'evidence/offline-process-readback.json'), JSON.stringify({
    kind: 'macos-offline-process-readback',
    ...expected, lifecycleEvidence, processObservation, ...result,
}) + '\n', { flag: 'wx', mode: 0o600 });
console.log('Replayed exact installed root, driver, descendants, and native exit events.');
