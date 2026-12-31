import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';

// Independent workspace reviewers. A key change requires a new source freeze and calibration.
// Never obtain a verification key from an input receipt, review branch, or a job environment.
const keys = Object.freeze({
    installer: 'MCowBQYDK2VwAyEAkZxZG87cHXdIqKubmUqp3/KmahZ0D5smwV675MHH3jY=',
    memory: 'MCowBQYDK2VwAyEAqOQN7VKj7fcVXPvk1RdLsc5aSDTD4/4wldCpF+BurVk=',
});

export function reviewSubject(bytes) {
    assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0);
    return { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}
export function canonicalRecord(value) {
    return Buffer.from(JSON.stringify(value) + '\n');
}
export function verifyReleaseReview(role, review, subject) {
    assert.ok(Object.hasOwn(keys, role));
    assert.ok(review && typeof review === 'object', 'Independent review is required.');
    const { reviewer, reviewedAt, rationale, signature, ...rest } = review;
    assert.equal(reviewer, 'independent-workspace-' + role);
    assert.equal(new Date(reviewedAt).toISOString(), reviewedAt);
    assert.ok(
        typeof rationale === 'string' && rationale.trim().length >= 32 && rationale.length <= 4096,
    );
    const statement = {
        schemaVersion: 1,
        kind: 'diagnostic-hub-release-review',
        repository: 'brucerry/embedded-linux-diagnostic-hub',
        role,
        subject: reviewSubject(subject),
        decision: 'approved',
    };
    assert.deepEqual(rest, statement, 'Review subject or scope differs from the submitted bytes.');
    const bytes = canonicalRecord({ ...statement, reviewer, reviewedAt, rationale });
    assert.match(signature, /^[a-zA-Z0-9+/]{86}==$/);
    const sig = Buffer.from(signature, 'base64');
    assert.equal(sig.toString('base64'), signature);
    const key = createPublicKey({
        key: Buffer.from(keys[role], 'base64'),
        format: 'der',
        type: 'spki',
    });
    assert.ok(verify(null, bytes, key, sig), 'Independent review signature failed.');
}
