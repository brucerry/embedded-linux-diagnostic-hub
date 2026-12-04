import assert from 'node:assert/strict';
import { readBoundedReceiptBytes } from './bounded-receipt-json.mjs';
import { digest, hashFile } from './staged-artifact-gate.mjs';
import { WINDOWS_SETUP_ASSET, validateWindowsSetupInfo } from './windows-setup-release.mjs';

const yes = ['installObserved', 'finishObserved', 'appLaunched', 'setupStandard', 'appStandard',
    'cleanAppExit', 'coldDefaultProfile', 'stderrEmpty', 'ownedAccountRemoved'];
const other = ['autoLaunch', 'releaseAcceptance', 'previousCandidateByteMatch', 'setupExit',
    'launchArgumentCount', 'runtimeOverrideCount', 'payloadFiles', 'source',
    'setupSHA256', 'payloadManifestSHA256', 'installedAppSHA256'];

async function jsonBytes(file, cap, expected) {
    assert.match(expected, /^[a-f0-9]{64}$/);
    const raw = await readBoundedReceiptBytes(file, cap);
    assert.equal(digest(raw), expected, 'Retained evidence does not match the selected digest.');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
}

// The package and evidence digests are selected outside this reader. A passing
// handoff correlates a bounded diagnostic with staged bytes; it authenticates
// neither the originating runner nor full installer qualification.
export async function bindWindowsColdSetup(paths, selected) {
    const { sourceCommit, version, setup, descriptorSHA256, payloadManifestSHA256, observationSHA256 } = selected;
    const actual = await hashFile(paths.setup, WINDOWS_SETUP_ASSET);
    assert.deepEqual(actual, setup, 'Staged Setup differs from the selected package.');
    const info = validateWindowsSetupInfo(
        await jsonBytes(paths.descriptor, 16384, descriptorSHA256),
        { version, commit: sourceCommit, asset: setup.name, bytes: setup.bytes, sha256: setup.sha256 },
    );
    assert.equal(info.payloadManifestSHA256, payloadManifestSHA256, 'Descriptor refers to a different payload.');
    const manifest = await jsonBytes(paths.manifest, 131072, payloadManifestSHA256);
    assert.equal(manifest.sourceCommit, sourceCommit);
    assert.equal(manifest.layout, 'windows-nsis');
    assert.equal(manifest.files.length, 72);
    assert.equal(new Set(manifest.files.map((f) => f.path.toLowerCase())).size, manifest.files.length);
    const app = manifest.files.filter((f) => f.path === 'Diagnostic Hub.exe');
    assert.equal(app.length, 1);
    assert.match(app[0].sha256, /^[a-f0-9]{64}$/);
    const record = await jsonBytes(paths.observation, 4096, observationSHA256);
    assert.deepEqual(Object.keys(record).sort(), [...yes, ...other].sort());
    for (const key of yes) assert.equal(record[key], true, 'Required observation: ' + key);
    for (const key of ['autoLaunch', 'releaseAcceptance']) assert.equal(record[key], false);
    assert.equal(typeof record.previousCandidateByteMatch, 'boolean');
    for (const key of ['setupExit', 'launchArgumentCount', 'runtimeOverrideCount'])
        assert.equal(record[key], 0);
    assert.equal(record.payloadFiles, manifest.files.length);
    assert.equal(record.source, sourceCommit);
    assert.equal(record.setupSHA256, setup.sha256);
    assert.equal(record.payloadManifestSHA256, payloadManifestSHA256);
    assert.equal(record.installedAppSHA256, app[0].sha256);
    return { kind: 'windows-cold-setup-byte-binding', sourceCommit, setup, payloadManifestSHA256,
        observationSHA256, releaseAcceptance: false };
}
