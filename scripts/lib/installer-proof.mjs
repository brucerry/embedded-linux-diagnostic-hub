import assert from 'node:assert/strict';
import path from 'node:path';
import { realpath, mkdir, writeFile } from 'node:fs/promises';
import { readBoundedReceiptBytes } from './bounded-receipt-json.mjs';
import { canonicalRecord, reviewSubject, verifyReleaseReview } from './release-review.mjs';

export const installerProofSchema = 'native-installer-replay/v1';
export function parseRecord(bytes) {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    const data = JSON.parse(text);
    assert.ok(
        [
            JSON.stringify(data),
            JSON.stringify(data) + '\n',
            JSON.stringify(data, null, 2) + '\n',
        ].includes(text),
        'Noncanonical installer record.',
    );
    return data;
}
export function installerFields(expected) {
    const { version, sourceCommit, sourceTree, runId, runAttempt, lane } = expected;
    return { version, sourceCommit, sourceTree, runId, runAttempt, lane };
}
export function compareInstallerFields(actual, expected) {
    for (const [name, value] of Object.entries(installerFields(expected)))
        assert.equal(actual[name], value, 'Installer ' + name + ' mismatch');
}
export function safeEvidencePath(relative) {
    assert.ok(
        typeof relative === 'string' &&
            relative.length < 512 &&
            /^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/.test(relative),
    );
    assert.ok(
        relative.split('/').every((part) => part !== '.' && part !== '..' && !part.endsWith('.')),
    );
    return relative;
}
export async function installerReader(root) {
    const base = await realpath(root);
    return async (file, max = 128 * 1024) => {
        const selected = path.join(base, safeEvidencePath(file));
        assert.equal(await realpath(selected), selected, 'Aliased installer input.');
        if (max === 0) {
            // Zero is meaningful for a captured Mac helper stream only. Still require
            // a real, unaliased empty file behind every such retained observation.
            assert.match(file, /^evidence\/child-(?:[0-9]|1[0-7])\.(?:stdout|stderr)$/);
            const { hashFile } = await import('./staged-artifact-gate.mjs');
            const { bytes } = await hashFile(selected);
            assert.equal(bytes, 0, 'Expected an empty native stream.');
            return Buffer.alloc(0);
        }
        return readBoundedReceiptBytes(selected, max);
    };
}
export async function writeEvidence(root, files) {
    for (const [file, bytes] of files) {
        const destination = path.join(root, safeEvidencePath(file));
        await mkdir(path.dirname(destination), { recursive: true });
        await writeFile(destination, bytes, { flag: 'wx', mode: 0o600 });
    }
}

/** The producer and both consumers rebuild the complete draft from fixed raw file names.
 * The caller supplies only the independently selected release context and a bounded reader. */
export async function buildInstallerProof(expected, read) {
    const { installerCases, laneDefinition, laneFiles, validateCases, validateArtifactRecords } =
        await import('./staged-artifact-gate.mjs');
    const { consumeInstallerLifecycleEvidence } =
        await import('./installer-lifecycle-evidence.mjs');
    const context = installerFields(expected);
    const lane = laneDefinition(context.lane);
    const required = installerCases(context.lane).filter(
        (id) => id !== 'windows-nsis:offline-launch',
    );
    const selected = laneFiles(context.version, context.lane).map((name) =>
        expected.artifacts.find((a) => a.name === name),
    );
    assert.ok(selected.every(Boolean), 'Incomplete installer asset set.');
    validateArtifactRecords(expected.artifacts, selected);
    const files = new Map(),
        groups = new Map(required.map((id) => [id, []]));
    function add(id, name, bytes) {
        safeEvidencePath(name);
        assert.ok(
            !files.has(name) && groups.has(id),
            'Duplicate installer input or unexpected case: ' + name,
        );
        assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= 16 * 1024 * 1024);
        const ref = { path: name, ...reviewSubject(bytes) };
        groups.get(id).push(ref);
        files.set(name, bytes);
        return ref;
    }
    const raw = async (id, name, limit) => {
        const bytes = await read(name, limit);
        add(id, name, bytes);
        return bytes;
    };
    const json = async (id, name, limit) => parseRecord(await raw(id, name, limit));
    const cases = [];
    const complete = (id, command, observation) => {
        const asset =
            lane.platform === 'darwin'
                ? 'Diagnostic-Hub-macos-' + lane.arch + '.zip'
                : lane.platform === 'win32'
                  ? 'Diagnostic-Hub-Windows-x64-Setup.exe'
                  : id.startsWith('linux-folder:')
                    ? 'Diagnostic-Hub-linux-x64.tar.gz'
                    : 'Diagnostic-Hub-linux-x64.AppImage';
        const file = 'cases/' + id.replace(':', '/') + '.json';
        const envelope = {
            schemaVersion: 1,
            kind: 'installer-case-observation',
            ...context,
            caseId: id,
            package: selected.find((row) => row.name === asset),
            observation,
        };
        if (!files.has(file)) add(id, file, canonicalRecord(envelope));
        else
            assert.deepEqual(
                parseRecord(files.get(file)),
                envelope,
                'Retained installer envelope changed.',
            );
        const evidence = groups.get(id);
        const lifecycleEvidence = evidence.find((ref) => ref.path === file);
        cases.push({
            id,
            status: 'passed',
            command,
            exitCode: 0,
            signal: null,
            lifecycleEvidence,
            evidence,
        });
    };
    const collect = {
        expected: { ...context, artifacts: selected },
        raw,
        json,
        complete,
        required,
        files,
    };
    let runtime;
    if (lane.platform === 'darwin')
        runtime = await (await import('./macos-installer-proof.mjs')).macInstallerProof(collect);
    else if (lane.platform === 'linux')
        runtime = await (await import('./linux-installer-proof.mjs')).linuxInstallerProof(collect);
    else if (lane.platform === 'win32')
        runtime = await (
            await import('./windows-installer-proof.mjs')
        ).windowsInstallerProof(collect);
    else throw Error('Installer lifecycle evidence blocked: missing native replay for ' + lane.id);
    validateCases(cases, required);
    assert.deepEqual(
        cases.map((c) => c.id),
        required,
    );
    const draft = {
        schemaVersion: 2,
        kind: 'native-installer-lifecycle',
        status: 'awaiting-independent-review',
        proof: installerProofSchema,
        ...context,
        runtime,
        artifacts: selected,
        cases,
    };
    const replay = await consumeInstallerLifecycleEvidence(
        draft,
        expected,
        async (name, maximum) => {
            const bytes = files.get(name);
            assert.ok(bytes && bytes.length <= maximum);
            return bytes;
        },
    );
    assert.ok(replay.observations.every((row) => row.status !== 'unsupported-native-case'));
    return { draft, files };
}
export function reviewedInstaller(draft, review) {
    assert.equal(draft.status, 'awaiting-independent-review');
    assert.equal(draft.proof, installerProofSchema);
    verifyReleaseReview('installer', review, canonicalRecord(draft));
    return { ...draft, status: 'passed', review };
}
export async function replayReviewedInstaller(receipt, expected, read) {
    assert.equal(
        receipt.proof,
        installerProofSchema,
        'Installer lifecycle evidence blocked: independent native replay and review required.',
    );
    const { draft } = await buildInstallerProof(expected, read);
    assert.deepEqual(
        receipt,
        reviewedInstaller(draft, receipt.review),
        'Release receipt differs from the reviewed native replay.',
    );
    return { status: 'passed', lane: expected.lane, caseCount: draft.cases.length };
}
