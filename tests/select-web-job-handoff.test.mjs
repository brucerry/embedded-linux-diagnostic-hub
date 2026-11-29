import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { selectWebJobHandoff, checkWebJobHandoff } from '../scripts/lib/select-web-job-handoff.mjs';
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const archive = Buffer.from('inert archive-sized blob, not release bytes');
const record = Buffer.from('inert companion record');
const expected = { repository: 'brucerry/embedded-linux-diagnostic-hub',
    runId: '123', attempt: '2', sourceCommit: 'a'.repeat(40) };
const handoff = { ...expected, artifactId: '999', transportSHA256: 'c'.repeat(64),
    archiveSHA256: digest(archive), recordSHA256: digest(record) };
test('current producer and exact bytes do not imply independent provenance', () => {
    assert.equal(selectWebJobHandoff(handoff, expected).artifactId, '999');
    assert.deepEqual(checkWebJobHandoff(handoff, expected, archive, record), {
        artifactId: '999', innerDigestsMatch: true, independentUploaderVerified: false,
        transportDigestVerified: false, releaseAcceptance: false,
    });
});
test('previous-attempt outputs cannot select an ID for a partial rerun', () => {
    assert.throws(() => selectWebJobHandoff({ ...handoff, attempt: '1' }, expected), /producer attempt/);
});
test('IDs cannot select a wildcard, multiple artifacts or numeric coerced values', () => {
    for (const artifactId of ['*', '5,6', 999, '009', '999\n', ''])
        assert.throws(() => selectWebJobHandoff({ ...handoff, artifactId }, expected));
});
test('reject other source, identity and independent inner-byte mismatches', () => {
    for (const patch of [{ runId: '124' }, { repository: 'a/b' }, { sourceCommit: 'b'.repeat(40) }])
        assert.throws(() => selectWebJobHandoff({ ...handoff, ...patch }, expected));
    assert.throws(() => checkWebJobHandoff(handoff, expected, record, record), /Archive hash/);
    assert.throws(() => checkWebJobHandoff(handoff, expected, archive, archive), /Build record hash/);
});
