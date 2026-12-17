'use strict';
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
function baseline(journal) {
  assert.ok(Buffer.isBuffer(journal) && journal.length > 0 && journal.length <= 32 * 1024 ** 2);
  const rows = journal.toString('utf8').split('\n');
  assert.equal(rows.pop(), '');
  const sha = createHash('sha256');
  let bytes = 0;
  for (const line of rows) {
    const { bytes: encoded } = JSON.parse(line);
    assert.equal(typeof encoded, 'string');
    const decoded = Buffer.from(encoded, 'base64');
    assert.equal(decoded.toString('base64'), encoded);
    sha.update(decoded);
    bytes += decoded.length;
  }
  assert.ok(bytes > 0);
  return Object.freeze({ bytes, frames: rows.length, payloadSHA256: sha.digest('hex'),
    journalSHA256: createHash('sha256').update(journal).digest('hex') });
}
module.exports = { baseline };
