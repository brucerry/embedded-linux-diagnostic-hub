import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readBoundedReceiptBytes } from '../lib/bounded-receipt-json.mjs';
import { macAsset } from '../lib/macos-release.mjs';
import { digest, hashFile, laneFiles } from '../lib/staged-artifact-gate.mjs';
import {
    interruptedRepairCase,
    interruptedRepairKind,
    interruptedRepairRecords,
    readMacInterruptedRepair,
} from '../lib/macos-interrupted-repair-evidence.mjs';

assert.equal(process.platform, 'darwin');
const root = await realpath(process.env.GITHUB_WORKSPACE);
assert.equal(root, process.cwd());
const git = (...args) => execFileSync('/usr/bin/git', args, { encoding: 'utf8' }).trim();
const sourceCommit = git('rev-parse', 'HEAD');
const sourceTree = git('rev-parse', 'HEAD^{tree}');
assert.equal(sourceCommit, process.env.GITHUB_SHA);
assert.equal(git('status', '--porcelain', '--untracked-files=no'), '');
const runId = process.env.GITHUB_RUN_ID;
const runAttempt = process.env.GITHUB_RUN_ATTEMPT;
for (const value of [runId, runAttempt]) assert.match(value, /^[1-9][0-9]{0,31}$/);
const lane = 'darwin-' + process.arch;
assert.equal(process.arch, process.env.HUB_MAC_ARCH);
const version = '0.6.0';
const evidenceRoot = path.join(root, 'validation/macos-installer');
const artifacts = await Promise.all(
    laneFiles(version, lane).map(async (name) => {
        const file = path.join(root, 'release', name);
        assert.equal(await realpath(file), file);
        return hashFile(file, name);
    }),
);
const read = async (relative, maximum) => {
    const file = path.join(evidenceRoot, relative);
    assert.equal(await realpath(file), file);
    return readBoundedReceiptBytes(file, maximum);
};
const records = {};
for (const [role, { file, maximum }] of Object.entries(interruptedRepairRecords(lane))) {
    const bytes = await read(file, maximum);
    records[role] = { path: file, bytes: bytes.length, sha256: digest(bytes) };
}
const context = { version, sourceCommit, sourceTree, lane, runId, runAttempt };
const observation = { kind: interruptedRepairKind, records };
const result = await readMacInterruptedRepair(
    observation,
    { id: interruptedRepairCase, evidence: Object.values(records) },
    { ...context, artifacts },
    read,
);
const projection = {
    schemaVersion: 1,
    kind: 'installer-case-observation',
    ...context,
    caseId: interruptedRepairCase,
    package: artifacts.find(({ name }) => name === macAsset(process.arch)),
    observation,
};
const file = 'cases/' + interruptedRepairCase.replace(':', '/') + '.json';
const data = Buffer.from(JSON.stringify(projection) + '\n');
await mkdir(path.dirname(path.join(evidenceRoot, file)), { recursive: true, mode: 0o700 });
await writeFile(path.join(evidenceRoot, file), data, { flag: 'wx', mode: 0o600 });
await writeFile(
    path.join(evidenceRoot, 'interrupted-recovery/native-activation-readback.json'),
    JSON.stringify({
        ...result,
        ...context,
        artifacts,
        lifecycleEvidence: { path: file, bytes: data.length, sha256: digest(data) },
        records,
    }) + '\n',
    { flag: 'wx', mode: 0o600 },
);
