import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const id = /^[1-9][0-9]{0,19}$/;
const sha = /^[a-f0-9]{64}$/;
const commit = /^[a-f0-9]{40}$/;
const control = ['repository', 'runId', 'attempt', 'sourceCommit'];
const payload = ['artifactId', 'transportSHA256', 'archiveSHA256', 'recordSHA256'];
function regex(value, pattern) {
    return typeof value === "string" && pattern.exec(value)?.[0] === value;
}
function exactKeys(value, fields) {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value));
    assert.deepEqual(Object.keys(value).sort(), [...fields].sort());
}

/** Select an immutable ID from the trusted workflow output, not from artifact contents. */
export function selectWebJobHandoff(handoff, expected) {
    exactKeys(expected, control);
    exactKeys(handoff, [...control, ...payload]);
    assert.equal(expected.repository, 'brucerry/embedded-linux-diagnostic-hub');
    assert.ok(regex(expected.runId, id) && regex(expected.attempt, id));
    assert.ok(regex(expected.sourceCommit, commit));
    for (const key of control)
        assert.equal(handoff[key], expected[key], 'Wrong producer ' + key);
    assert.ok(regex(handoff.artifactId, id), 'Expect one exact artifact ID');
    for (const key of payload.slice(1))
        assert.ok(regex(handoff[key], sha), 'Missing or invalid ' + key);
    return Object.freeze({
        artifactId: handoff.artifactId,
        transportSHA256: handoff.transportSHA256,
        archiveSHA256: handoff.archiveSHA256,
        recordSHA256: handoff.recordSHA256,
    });
}
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function checkWebJobHandoff(handoff, expected, archive, record) {
    const picked = selectWebJobHandoff(handoff, expected);
    assert.ok(Buffer.isBuffer(archive) && archive.length > 0 && archive.length <= 128 * 1024 ** 2);
    assert.ok(Buffer.isBuffer(record) && record.length > 0 && record.length <= 16 * 1024 ** 2);
    assert.equal(digest(archive), picked.archiveSHA256, 'Archive hash differs');
    assert.equal(digest(record), picked.recordSHA256, 'Build record hash differs');
    return Object.freeze({
        artifactId: picked.artifactId,
        innerDigestsMatch: true,
        independentUploaderVerified: false,
        transportDigestVerified: false,
        releaseAcceptance: false,
    });
}
