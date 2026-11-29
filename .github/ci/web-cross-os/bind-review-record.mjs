import assert from 'node:assert/strict';

// A diagnostic digest envelope, not a replacement for the retained producer record.
const fields = ['archiveSHA256', 'checksumSHA256', 'inventorySHA256'];
const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const githubId = value => typeof value === 'string' && /^[1-9][0-9]{0,31}$/.test(value);

export function bindReviewRecord(producer, local, expected) {
    assert.deepEqual(Object.keys(producer).sort(), [
        ...fields, 'attempt', 'recordSHA256', 'run', 'sourceCommit', 'toolingCommit',
    ].sort());
    assert.deepEqual(Object.keys(local).sort(), [
        ...fields, 'attempt', 'custodyRecordSHA256', 'run', 'sourceCommit', 'toolingCommit',
    ].sort());
    for (const receipt of [producer,local]) {
        for (const k of ['run','attempt']) {
            assert.ok(githubId(receipt[k]));
            assert.equal(receipt[k],expected[k]);
        }
        for (const k of ['sourceCommit','toolingCommit']) {
            assert.match(receipt[k],/^[a-f0-9]{40}$/);
            assert.equal(receipt[k],expected[k]);
        }
    }
    assert.ok(sha(producer.recordSHA256) && sha(local.custodyRecordSHA256));
    for (const k of fields) {
        assert.ok(sha(producer[k]));
        assert.equal(local[k],producer[k], 'Independent build differs: ' + k);
    }
    return Object.freeze({ archiveSHA256: producer.archiveSHA256,
        selectedProducerRecordSHA256: producer.recordSHA256,
        localCustodyRecordSHA256: local.custodyRecordSHA256, releaseAcceptance: false });
}
