import assert from 'node:assert/strict';
import { validateMacPayloadIdentity } from './macos-payload-identity.mjs';

export const MAC_ARCHES = ['x64', 'arm64'];
// Official v0.5.2 release launcher asset 640746877, byte-identical to this pinned source.
export const macV052Launcher = Object.freeze({
    version: '0.5.2',
    sourceCommit: '2f84f429214633374e56159296b87c188d64c5f2',
    name: 'download-run-macos-v0.5.2.sh',
    bytes: 9374,
    sha256: 'eb2583be22d9d1a8e64b0427d5d6f22d82efeb37c22c3ce13b4647972d38ca97',
});

export const macAsset = (arch) => `Diagnostic-Hub-macos-${arch}.zip`;
export const macManifest = (arch) => `macos-build-info-${arch}.json`;

export function validateMacManifest(info, { arch, version, commit, sha256 }) {
    assert.ok(MAC_ARCHES.includes(arch), 'Unsupported Mac architecture.');
    assert.equal(info.platform, 'darwin');
    assert.equal(info.arch, arch);
    assert.equal(info.version, version);
    assert.match(info.commit, /^[a-f0-9]{40}$/);
    assert.equal(info.commit, commit);
    assert.equal(info.asset, macAsset(arch));
    assert.match(info.sha256, /^[a-f0-9]{64}$/);
    assert.equal(info.sha256, sha256);
    assert.match(info.asarSHA256, /^[a-f0-9]{64}$/);
    // Historical manifests remain historical. Current native admission separately requires
    // this new real producer binding; absence is never silently filled from an input tree.
    if (info.payloadIdentity !== undefined) {
        validateMacPayloadIdentity(info.payloadIdentity);
        assert.equal(info.payloadIdentity.asarSHA256, info.asarSHA256);
    }
    assert.equal(info.bundleIdentifier, 'dev.diagnostichub.desktop');
    assert.match(info.minimumMacOSVersion, /^\d+\.\d+(?:\.\d+)?$/);
    assert.equal(info.signature, 'ad-hoc');
    assert.equal(info.adHocIntegrityVerified, true);
    assert.equal(info.notarized, false);
    assert.equal(info.gatekeeperDownloadedAppQualified, false);
    return info;
}
