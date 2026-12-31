import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const sourceCommit = 'f133128d3a0ccc5488011438a469ea22ab6d2f9b';
const sourceTree = '3ddecd3e7625d1b8d073dd42b387ee7f01e74b0c';
const [lane, evidenceArg] = process.argv.slice(2);
assert.equal(process.argv.length, 4);
const evidence = path.resolve(evidenceArg);
const gate = path.resolve('scripts/staged-artifact-gate.mjs');
const {
    consumerCases, nativeRuntimeBindings, readBoundedJSON, verifyEvidence,
    validateRetainedRuntimeIdentity,
} = await import(pathToFileURL(path.resolve('scripts/lib/staged-artifact-gate.mjs')));
const command = process.platform === 'linux' ? 'xvfb-run' : process.execPath;
const args = [gate, 'consume', lane];
const child = spawnSync(command, process.platform === 'linux' ? ['-a', process.execPath, ...args] : args, {
    stdio: 'inherit',
    env: { ...process.env, GITHUB_SHA: sourceCommit, GITHUB_REF_NAME: 'v0.6.0', HUB_PLATFORM_EVIDENCE: evidence },
    timeout: 20 * 60 * 1000,
});
assert.ifError(child.error);
assert.equal(child.signal, null);
const result = await readBoundedJSON(path.join(evidence, lane + '.json'));
assert.equal(result.sourceCommit, sourceCommit);
assert.equal(result.sourceTree, sourceTree);
assert.equal(result.runId, process.env.GITHUB_RUN_ID);
assert.equal(result.runAttempt, process.env.GITHUB_RUN_ATTEMPT);
assert.equal(result.lane, lane);
assert.equal(result.kind, 'staged-native-consumer');
assert.equal(result.status, 'blocked');
assert.equal(child.status, 1);
assert.match(result.failure, /ENOENT: no such file or directory/);
const missing = path.resolve('validation/installers', lane + '.json');
assert.ok(result.failure.includes(missing), 'The staged consumer did not reach installer receipt admission.');
assert.deepEqual(result.cases.map(({ id }) => id), consumerCases(lane));
for (const recorded of result.cases) {
    assert.equal(recorded.status, 'passed');
    assert.equal(recorded.exitCode, 0);
    assert.equal(recorded.signal, null);
}
await verifyEvidence(evidence, result.cases);
const expected = { ...result };
if (process.platform === 'darwin') {
    const { readStagedMacRuntimeBinding } = await import(
        pathToFileURL(path.resolve('scripts/lib/staged-mac-runtime.mjs'))
    );
    expected.macRuntimeBinding = await readStagedMacRuntimeBinding(
        path.resolve('release'), evidence, result, expected,
    );
}
for (const caseId of Object.keys(nativeRuntimeBindings(lane))) {
    const identity = JSON.parse(await readFile(path.join(evidence, lane, caseId + '.json'), 'utf8'));
    validateRetainedRuntimeIdentity(identity, result, { ...expected, caseId }, caseId);
}
await writeFile(path.join(evidence, lane + '-preflight.json'), JSON.stringify({
    kind: 'staged-native-runtime-preflight',
    sourceCommit,
    sourceTree,
    lane,
    cases: result.cases.map(({ id }) => id),
    artifacts: result.artifacts,
    runId: result.runId,
    runAttempt: result.runAttempt,
    status: 'native-cases-verified',
    releaseAcceptance: false,
    blockingStage: 'authoritative-installer-receipt',
}, null, 2) + '\n', { flag: 'wx' });
console.log('Verified every native case before installer receipt admission.');
