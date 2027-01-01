import assert from 'node:assert/strict';
import { canonicalRecord, reviewSubject, verifyReleaseReview } from './release-review.mjs';

export const fastReviewFile = 'reviews/memory/linux-fast.json';
export const fastReviewRef = (commit) => {
    assert.match(commit, /^[a-f0-9]{40}$/);
    return 'refs/heads/reviews/v060-fast-' + commit;
};

// Main must keep working after the short-lived review branches have been merged.
// A single Git note carries the same signed envelope under its exact source ID.
export function fastReviewLocation(commit, ref) {
    assert.match(commit, /^[a-f0-9]{40}$/);
    if (ref === 'refs/heads/main') {
        return { ref: 'refs/notes/diagnostic-hub/linux-fast/' + commit, file: commit };
    }
    return { ref: fastReviewRef(commit), file: fastReviewFile };
}

// Bind adoption to the exact checkout and exact bytes, separately from the signed
// full-product budgets and results. Never take the verification key from the ref.
export function linuxFastSubject(source, bytes) {
    assert.match(source.commit, /^[a-f0-9]{40}$/);
    assert.match(source.tree, /^[a-f0-9]{40}$/);
    assert.match(source.sourceSHA256, /^[a-f0-9]{64}$/);
    assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= 48000);
    const json = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    assert.equal(json, json.trim());
    assert.doesNotMatch(json, /[\r\n\0]/);
    const policy = JSON.parse(json);
    assert.equal(policy.sourceSHA256, source.sourceSHA256);
    assert.equal(policy.reviewed, true);
    assert.equal(policy.profile, 'fast');
    assert.equal(policy.runtime, 'linux/x64/v24.22.2');
    assert.equal(policy.observerMode, 'sampled');
    assert.equal(policy.gcMode, 'forced-diagnostic');
    return canonicalRecord({
        schemaVersion: 1,
        kind: 'diagnostic-hub-linux-fast-adoption',
        repository: 'brucerry/embedded-linux-diagnostic-hub',
        version: '0.6.0',
        sourceCommit: source.commit,
        sourceTree: source.tree,
        sourceSHA256: source.sourceSHA256,
        policy: reviewSubject(bytes),
    });
}

export function verifyLinuxFastDecision(source, raw) {
    assert.ok(Buffer.isBuffer(raw) && raw.length > 0 && raw.length <= 65536);
    const { policy, sha256, review } = JSON.parse(raw.toString('utf8'));
    assert.ok(raw.equals(canonicalRecord({ policy, sha256, review })));
    assert.equal(typeof policy, 'string');
    const bytes = Buffer.from(policy, 'utf8');
    assert.equal(bytes.toString('utf8'), policy);
    assert.match(sha256, /^[a-f0-9]{64}$/);
    assert.equal(reviewSubject(bytes).sha256, sha256);
    verifyReleaseReview('memory', review, linuxFastSubject(source, bytes));
    return { bytes, sha256 };
}
