import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
export function verifyStockSaveBytes(json, fixture) {
    assert.ok(Buffer.byteLength(json) <= 2 * 1024 * 1024);
    const doc = JSON.parse(json);
    assert.equal(doc.schemaVersion, 3);
    assert.equal(doc.throughSequence, fixture.sequence);
    assert.equal(doc.summary.captures, 1);
    assert.equal(doc.summary.verifiedCommittedBytes, fixture.bytes);
    assert.equal(doc.captures.length, 1);
    const selected = doc.captures[0];
    assert.equal(selected.capture.id, fixture.id);
    assert.equal(selected.capture.sequence, fixture.sequence);
    assert.equal(selected.capture.committedBytes, fixture.bytes);
    const raw = Buffer.concat(selected.rawObservations.map(({base64}) => {
        assert.ok(typeof base64 === 'string' && base64.length <= 90000);
        const decoded = Buffer.from(base64, 'base64');
        assert.equal(decoded.toString('base64'), base64);
        return decoded;
    }));
    assert.equal(raw.length, fixture.bytes);
    assert.equal(createHash('sha256').update(raw).digest('hex'), fixture.sha256);
    return raw.length;
}
export function verifyStockSaveFailure(status, alert, entries) {
    assert.equal(status, 'Export did not complete; stored captures are retained.');
    assert.match(alert, /\bENOSPC\b|no space left on device/i);
    assert.deepEqual(entries, []);
}
