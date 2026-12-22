import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { consumeInstallerLifecycleEvidence } from '../scripts/lib/installer-lifecycle-evidence.mjs';
import { macPayloadIdentity } from '../scripts/lib/macos-payload-identity.mjs';
import { installerMemoryFixture } from './fixtures/installer-lifecycle-memory.mjs';

const sha = (x) => createHash('sha256').update(x).digest('hex');
const id = 'macos-bundle:install';
function fixture() {
    const f = installerMemoryFixture(),
        { expected } = f;
    const selected = (name) => expected.artifacts.find((row) => row.name === name);
    const archive = selected('Diagnostic-Hub-macos-arm64.zip');
    const payloadIdentity = macPayloadIdentity([
        { path: 'Contents', kind: 'directory', mode: 0o755 },
        { path: 'Contents/MacOS', kind: 'directory', mode: 0o755 },
        { path: 'Contents/Resources', kind: 'directory', mode: 0o755 },
        ...[
            'Contents/Info.plist',
            'Contents/Resources/app.asar',
            'Contents/MacOS/Diagnostic Hub',
        ].map((path) => ({ path, kind: 'file', bytes: 1, mode: 0o755, sha256: sha(path) })),
    ]);
    const shippingBuildInfo = {
        platform: 'darwin',
        arch: 'arm64',
        version: expected.version,
        commit: expected.sourceCommit,
        asset: archive.name,
        sha256: archive.sha256,
        asarSHA256: payloadIdentity.asarSHA256,
        payloadIdentity,
        bundleIdentifier: 'dev.diagnostichub.desktop',
        minimumMacOSVersion: '13.0.0',
        signature: 'ad-hoc',
        adHocIntegrityVerified: true,
        notarized: false,
        gatekeeperDownloadedAppQualified: false,
    };
    const bytes = Buffer.from(JSON.stringify(shippingBuildInfo, null, 2) + '\n');
    Object.assign(selected('macos-build-info-arm64.json'), {
        bytes: bytes.length,
        sha256: sha(bytes),
    });
    f.change(id, (v) => {
        v.observation = {
            kind: 'macos-helper-install-payload/v1',
            initialBundleAbsent: true,
            installMode: 'fixture-mediated-no-launch',
            helper: structuredClone(selected('download-run-macos.sh')),
            archiveInput: structuredClone(archive),
            helperReturn: { exitCode: 0, signal: null, error: null },
            shippingBuildInfo: structuredClone(shippingBuildInfo),
            installedPayload: {
                schemaVersion: 1,
                kind: 'macos-installed-payload-sample',
                caseId: id,
                version: expected.version,
                sourceCommit: expected.sourceCommit,
                sourceTree: expected.sourceTree,
                archive: structuredClone(archive),
                payloadIdentity: structuredClone(payloadIdentity),
                qualification: false,
            },
        };
    });
    return f;
}
const read = ({ receipt, expected, read }) =>
    consumeInstallerLifecycleEvidence(receipt, expected, read);
test('Mac clean native fixture install projection is checked but never qualifies release', async () => {
    const result = await read(fixture());
    assert.equal(result.releaseAcceptance, false);
    assert.deepEqual(
        result.observations.find((row) => row.caseId === id),
        {
            caseId: id,
            status: 'shipping-payload-and-fixture-install-consistent-unqualified',
        },
    );
});
test('Mac initial install rejects transformed build info despite valid ZIP and payload digests', async () => {
    const f = fixture();
    f.change(id, (v) => {
        v.observation.shippingBuildInfo.changed = true;
    });
    await assert.rejects(read(f));
});
test('Mac initial install requires exact helper, clean target, ordinary exit and payload', async () => {
    for (const bad of [
        (o) => {
            o.helper.sha256 = 'd'.repeat(64);
        },
        (o) => {
            o.initialBundleAbsent = false;
        },
        (o) => {
            o.helperReturn.signal = 'SIGTERM';
        },
        (o) => {
            o.installedPayload.qualification = true;
        },
        (o) => {
            o.installedPayload.payloadIdentity.inventorySHA256 = 'e'.repeat(64);
        },
        (o) => {
            o.archiveInput.bytes++;
        },
    ]) {
        const f = fixture();
        f.change(id, (v) => bad(v.observation));
        await assert.rejects(read(f));
    }
});
test('Mac initial-install projection rejects run, artifact or content substitution', async () => {
    for (const bad of [
        (v) => {
            v.runId = '124';
        },
        (v) => {
            v.sourceTree = 'a'.repeat(40);
        },
        (v) => {
            v.package.bytes++;
        },
    ]) {
        const f = fixture();
        f.change(id, bad);
        await assert.rejects(read(f));
    }
    const f = fixture();
    f.files.set('cases/macos-bundle/install.json', Buffer.from('{}\n'));
    await assert.rejects(read(f), /changed after verification/);
});
