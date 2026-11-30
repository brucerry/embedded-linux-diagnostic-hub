import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export function verifyExpectedWebPayload(archive, record, expected) {
    assert.equal(expected.kind, 'private-web-payload-reference');
    assert.equal(record.releaseAcceptance, false);
    assert.ok(Buffer.isBuffer(archive));
    assert.equal(archive.length, expected.archive.bytes, 'Baseline ZIP length differs');
    assert.equal(createHash('sha256').update(archive).digest('hex'), expected.archive.sha256,
        'Baseline ZIP SHA-256 differs');
    assert.deepEqual(record.archive, expected.archive, 'Baseline ZIP descriptor differs');
    assert.equal(expected.payload.length, 23);
    assert.deepEqual(record.payload, expected.payload, 'Baseline Web member census differs');
    return { exactZip: true, memberCount: expected.payload.length, releaseAcceptance: false };
}
