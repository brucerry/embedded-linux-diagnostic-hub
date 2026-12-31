import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readBoundedReceiptBytes } from '../lib/bounded-receipt-json.mjs';
import {
    consumeInstallerLifecycleEvidence,
    INSTALLER_CASE_LIMIT,
} from '../lib/installer-lifecycle-evidence.mjs';
import { digest, hashFile, installerCases } from '../lib/staged-artifact-gate.mjs';

const root = await realpath('candidate');
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
const sourceCommit = git('rev-parse', 'HEAD');
const sourceTree = git('rev-parse', 'HEAD^{tree}');
const { ORIGINAL_INSTALLER_RUN: runId, ORIGINAL_INSTALLER_ATTEMPT: runAttempt } = process.env;
assert.equal(sourceCommit, process.env.CANDIDATE);
assert.equal(sourceTree, process.env.TREE);
for (const value of [runId, runAttempt]) assert.match(value, /^[1-9][0-9]{0,31}$/);
const folderName = 'Diagnostic-Hub-linux-x64.tar.gz';
const archive = await hashFile(path.join(root, 'release', folderName));
assert.equal(archive.sha256, process.env.FOLDER_SHA256);
const expected = {
    version: '0.6.0',
    sourceCommit,
    sourceTree,
    runId,
    runAttempt,
    lane: 'linux-x64',
    artifacts: [archive],
};
const prefix = path.join(root, 'validation', `linux-folder-witness-${runId}-${runAttempt}`);

async function read(file) {
    assert.equal(await realpath(file), file);
    return readBoundedReceiptBytes(file, INSTALLER_CASE_LIMIT);
}

const combined = JSON.parse(await read(prefix + '-diagnostic-index.json'));
for (const key of ['version', 'sourceCommit', 'sourceTree', 'runId', 'runAttempt'])
    assert.equal(combined[key], expected[key]);
assert.deepEqual(combined.artifact, archive);
const retained = new Map();
async function retain(role, source, relative = source) {
    assert.ok(!retained.has(relative));
    assert.equal(source, path.posix.normalize(source));
    assert.match(source, /^cases\/linux-folder\/[a-zA-Z0-9/-]+\.json$/);
    const raw = await read(path.join(prefix + '-' + role, source));
    retained.set(relative, raw);
    return { path: relative, bytes: raw.length, sha256: digest(raw) };
}

const cases = [];
const roles = {
    repair: 'repair',
    'interrupted-recovery': 'recovery',
    'update-distinct-version': 'distinct-update',
};
for (const id of installerCases(expected.lane).filter((name) => name.startsWith('linux-folder:'))) {
    const effect = id.split(':')[1];
    const role = roles[effect] ?? 'lifecycle';
    const relative = 'cases/linux-folder/' + effect;
    const lifecycleEvidence = await retain(role, relative + '.json');
    const evidence = [lifecycleEvidence];
    if (role === 'distinct-update') {
        const raw = JSON.parse(retained.get(lifecycleEvidence.path));
        for (const reference of Object.values(raw.observation.effect.records)) {
            assert.deepEqual(await retain(role, reference.path), reference);
            evidence.push(reference);
        }
    } else {
        const registered = combined.suites.find((suite) => suite.role === role).cases;
        assert.deepEqual(
            registered.find((item) => item.path === lifecycleEvidence.path),
            lifecycleEvidence,
        );
        if (role === 'repair' || role === 'recovery')
            evidence.push(
                await retain(
                    role,
                    'cases/linux-folder/install.json',
                    relative + '/prior-install.json',
                ),
            );
    }
    cases.push({ id, lifecycleEvidence, evidence });
}
const result = await consumeInstallerLifecycleEvidence(
    { schemaVersion: 2, kind: 'native-installer-lifecycle', runId, runAttempt, cases },
    expected,
    (file) => retained.get(file),
);
assert.equal(result.observations.length, 9);
assert.ok(result.observations.every(({ status }) => status !== 'unsupported-native-case'));
assert.equal(result.releaseAcceptance, false);
const maintenanceProfiles = [];
for (const [role, operation] of [
    ['repair', 'repair'],
    ['distinct-update', 'update'],
]) {
    const dir = path.join(prefix + '-' + role, 'maintenance-profile-data');
    const record = JSON.parse(await read(path.join(dir, 'observation.json')));
    for (const field of ['sourceCommit', 'sourceTree', 'runId', 'runAttempt'])
        assert.equal(record[field], expected[field]);
    assert.equal(record.releaseAcceptance, false);
    assert.equal(record.operation, operation);
    assert.notEqual(record.priorTransaction, record.successorTransaction);
    assert.deepEqual(record.successor, archive);
    assert.equal(record.records.length, 4);
    for (const fileRole of ['knownHosts', 'updateReport']) {
        const bytes = [];
        for (const phase of ['before', 'after']) {
            const name = `${phase}-${fileRole}.json`;
            const raw = await read(path.join(dir, name));
            assert.deepEqual(
                record.records.filter((row) => row.name === name),
                [{ phase, role: fileRole, name, bytes: raw.length, sha256: digest(raw) }],
            );
            bytes.push(raw);
        }
        assert.ok(bytes[0].equals(bytes[1]), 'Saved ' + fileRole + ' bytes changed.');
    }
    maintenanceProfiles.push(record);
}
await writeFile(
    prefix + '-all-folder-case-readback.json',
    JSON.stringify({
        ...expected,
        ...result,
        maintenanceProfiles,
        readbackRunId: process.env.GITHUB_RUN_ID,
    }) + '\n',
    { flag: 'wx', mode: 0o600 },
);
