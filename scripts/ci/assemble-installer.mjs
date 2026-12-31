import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { readFile, realpath } from 'node:fs/promises';
import {
    buildInstallerProof,
    installerReader,
    reviewedInstaller,
    writeEvidence,
    parseRecord,
} from '../lib/installer-proof.mjs';
import { hashFile, laneFiles, verifyInstallerEvidence } from '../lib/staged-artifact-gate.mjs';
import { canonicalRecord, reviewSubject } from '../lib/release-review.mjs';
import { readBoundedReceiptBytes } from '../lib/bounded-receipt-json.mjs';

const [command, lane, source, destination, signatureFile] = process.argv.slice(2);
assert.ok(['prepare', 'seal', 'check'].includes(command));
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.GITHUB_REPOSITORY, 'brucerry/embedded-linux-diagnostic-hub');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const sourceCommit = git('rev-parse', 'HEAD');
assert.equal(sourceCommit, process.env.GITHUB_SHA);
assert.equal(git('status', '--porcelain', '--untracked-files=no'), '');
const sourceTree = git('rev-parse', 'HEAD^{tree}');
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const runId = process.env.GITHUB_RUN_ID,
    runAttempt = process.env.GITHUB_RUN_ATTEMPT;
const artifacts = await Promise.all(
    laneFiles(version, lane).map(async (name) => {
        const file = path.resolve('release', name);
        assert.equal(await realpath(file), file);
        return hashFile(file, name);
    }),
);
const expected = { version, sourceCommit, sourceTree, runId, runAttempt, lane, artifacts };
const read = await installerReader(source);
let selected = read;
if (command === 'prepare' && lane.startsWith('darwin-'))
    selected = await (await import('../lib/macos-installer-proof.mjs')).macRawReader(read);
if (command === 'prepare' && lane === 'linux-x64')
    selected = (await import('../lib/linux-installer-proof.mjs')).linuxRawReader(read, expected);
if (command === 'prepare' && lane === 'win32-x64')
    selected = (await import('../lib/windows-installer-proof.mjs')).windowsRawReader(read);
const { draft, files } = await buildInstallerProof(expected, selected);
const subject = canonicalRecord(draft);
if (command === 'prepare') {
    files.set('review-input.json', subject);
    await writeEvidence(destination, files);
    const again = await buildInstallerProof(expected, await installerReader(destination));
    assert.deepEqual(again.draft, draft);
} else {
    assert.deepEqual(await read('review-input.json', 1024 * 1024), subject);
    if (command === 'seal') {
        assert.equal(process.env.GITHUB_REF, 'refs/tags/v' + version);
        const review = parseRecord(await readBoundedReceiptBytes(signatureFile, 16384));
        const receipt = reviewedInstaller(draft, review);
        await verifyInstallerEvidence(source, receipt, expected);
        files.set(lane + '.json', canonicalRecord(receipt));
        await writeEvidence(destination, files);
        await verifyInstallerEvidence(destination, receipt, expected);
    }
}
console.log(
    JSON.stringify({
        lane,
        command,
        caseCount: draft.cases.length,
        files: files.size,
        ...reviewSubject(subject),
    }),
);
