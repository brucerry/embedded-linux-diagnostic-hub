import assert from 'node:assert/strict';
import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { inventoryMacPayload, macPayloadIdentity, sampleMacArchive, validateMacPayloadIdentity } from './macos-payload-identity.mjs';

const inputName = 'Diagnostic-Hub-macos-arm64.zip';
const outputName = 'Diagnostic Hub.app';
const allowed = new Set(['absent', 'browser-event-matches', 'present-other']);

export async function verifyExpanded(root, expected, classes) {
    assert.ok(path.isAbsolute(root) && await realpath(root) === root);
    assert.ok(Number.isInteger(expected.size) && expected.size > 0 && expected.size <= 268435456);
    assert.match(expected.sha256, /^[a-f0-9]{64}$/);
    validateMacPayloadIdentity(expected.payloadIdentity);
    assert.equal(classes.zipQuarantine, 'browser-marked');
    assert.ok(allowed.has(classes.bundleQuarantine));
    const archive = path.join(root, inputName), expanded = path.join(root, outputName);
    assert.ok((await lstat(expanded)).isDirectory() && await realpath(expanded) === expanded);
    const before = await sampleMacArchive(archive);
    assert.equal(before.bytes, expected.size);
    assert.equal(before.sha256, expected.sha256);
    const actual = macPayloadIdentity(await inventoryMacPayload(expanded));
    validateMacPayloadIdentity(actual, expected.payloadIdentity);
    assert.deepEqual(await sampleMacArchive(archive), before);
    return {
        archiveSHA256: before.sha256, bytes: before.bytes, payloadIdentity: actual,
        bundleQuarantine: classes.bundleQuarantine, localMetadataOnly: true,
        appLaunched: false, gatekeeperQualified: false, releaseAcceptance: false,
    };
}
