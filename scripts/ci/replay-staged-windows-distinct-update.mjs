import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { digest, hashFile, verifyEvidence } from '../lib/staged-artifact-gate.mjs';
import { consumeInstallerLifecycleEvidence } from '../lib/installer-lifecycle-evidence.mjs';
import {
    WINDOWS_DISTINCT_UPDATE_CASE,
    WINDOWS_DISTINCT_UPDATE_KIND,
    windowsDistinctUpdateReference,
} from '../lib/windows-distinct-update-evidence.mjs';
import { WINDOWS_SETUP_ASSET, windowsSetupInfoName } from '../lib/windows-setup-release.mjs';

const [input, assets, output] = process.argv.slice(2).map((file) => path.resolve(file));
assert.equal(process.argv.length, 5);
const source = {
    version: '0.6.0',
    sourceCommit: 'f133128d3a0ccc5488011438a469ea22ab6d2f9b',
    sourceTree: '3ddecd3e7625d1b8d073dd42b387ee7f01e74b0c',
    runId: '52919478767',
    runAttempt: '1',
    lane: 'win32-x64',
};
const infoName = windowsSetupInfoName(WINDOWS_SETUP_ASSET);
const setup = await hashFile(path.join(assets, WINDOWS_SETUP_ASSET));
const info = await hashFile(path.join(assets, infoName));
assert.equal(setup.sha256, 'd2db1efde77d668115807ab47e938b7a6addcc6e51457e16797fc098831976e9');
const expected = { ...source, artifacts: [setup, info] };
const inputs = {
    protectedPair: await readFile(path.join(input, 'protected-pair.json')),
    nativeUpdate: await readFile(path.join(input, 'native-update.json')),
    setupInfo: await readFile(path.join(assets, infoName)),
};
const casePath = 'cases/windows-nsis/update-distinct-version.json';

function assemble(raw) {
    const files = new Map();
    const records = Object.fromEntries(
        Object.entries(raw).map(([role, bytes]) => {
            const reference = windowsDistinctUpdateReference(role, bytes);
            files.set(reference.path, bytes);
            return [role, reference];
        }),
    );
    const data = Buffer.from(
        JSON.stringify({
            schemaVersion: 1,
            kind: 'installer-case-observation',
            ...source,
            caseId: WINDOWS_DISTINCT_UPDATE_CASE,
            package: setup,
            observation: { kind: WINDOWS_DISTINCT_UPDATE_KIND, records },
        }) + '\n',
    );
    files.set(casePath, data);
    const ref = { path: casePath, bytes: data.length, sha256: digest(data) };
    const item = {
        id: WINDOWS_DISTINCT_UPDATE_CASE,
        lifecycleEvidence: ref,
        evidence: [ref, ...Object.values(records)],
    };
    const envelope = {
        schemaVersion: 2,
        kind: 'native-installer-lifecycle',
        runId: source.runId,
        runAttempt: source.runAttempt,
        cases: [item],
    };
    return { files, envelope };
}

function replay({ files, envelope }) {
    return consumeInstallerLifecycleEvidence(envelope, expected, (file) => files.get(file));
}

function withNativeChange(change) {
    const record = JSON.parse(inputs.nativeUpdate);
    change(record);
    return assemble({ ...inputs, nativeUpdate: Buffer.from(JSON.stringify(record)) });
}

const genuine = assemble(inputs);
const restored = await replay(genuine);
assert.deepEqual(restored, {
    status: 'installer-lifecycle-unqualified',
    releaseAcceptance: false,
    observations: [
        {
            caseId: WINDOWS_DISTINCT_UPDATE_CASE,
            status: 'windows-distinct-update-and-owned-successor-consistent-unqualified',
        },
    ],
});

const negative = [
    withNativeChange((record) => (record.runId = '52919478768')),
    withNativeChange(
        (record) => (record.measurements.predecessor.id = record.measurements.final.tx),
    ),
    withNativeChange((record) => (record.measurements.liveSuccessor.exitCode = 1)),
    withNativeChange((record) => (record.measurements.liveSuccessor.processCreationMs = 1)),
    withNativeChange((record) => (record.measurements.profileCanaryAfterSHA256 = '0'.repeat(64))),
    assemble({ ...inputs, setupInfo: Buffer.concat([inputs.setupInfo, Buffer.from('\n')]) }),
];
for (const attempt of negative) await assert.rejects(replay(attempt));

await mkdir(output, { mode: 0o700 });
for (const [relative, bytes] of genuine.files) {
    const destination = path.join(output, relative);
    await mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
    await writeFile(destination, bytes, { flag: 'wx', mode: 0o600 });
}
await verifyEvidence(output, genuine.envelope.cases);
await writeFile(
    path.join(output, 'windows-update-evidence-readback.json'),
    JSON.stringify(
        {
            ...source,
            replayRunId: process.env.GITHUB_RUN_ID,
            protectedInstallerArtifact: setup,
            protectedDescriptorArtifact: info,
            nativeWitnessArtifactId: '18311318948',
            nativeWitnessSHA256: '98481772e9e341988d0f39a5a4c71f67cca7aebe4bb7870e2a18527aab942c5f',
            negativeControlsRejected: negative.length,
            ...restored,
        },
        null,
        2,
    ) + '\n',
    { flag: 'wx', mode: 0o600 },
);
console.log(
    'Replayed the Windows update record against the exact frozen Setup and its descriptor.',
);
