'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
function verifyReadback(report, journal, expectedId){
  assert.ok(Buffer.isBuffer(journal) && journal.length<=33554432);
  assert.match(expectedId,/^[a-f0-9-]{36}$/);
  assert.equal(report.captures.length,1);
  const row=report.captures[0];
  assert.equal(row.capture.id,expectedId);
  assert.equal(row.captureComplete,true);
  const lines=journal.toString('utf8').split('\n');
  assert.equal(lines.pop(),'');
  assert.ok(lines.length>0);
  assert.equal(row.rawObservations.length,lines.length);
  const sha=createHash('sha256');
  let total=0;
  for(const [i,line] of lines.entries()){
    const a=JSON.parse(line), b=row.rawObservations[i];
    for(const key of ['observation','receivedAt','stream','offset','totalBytes','crc32']) assert.equal(a[key],b[key]);
    assert.equal(b.base64,a.bytes);
    let bytes=Buffer.from(a.bytes,'base64');assert.equal(bytes.toString('base64'),a.bytes);
    sha.update(bytes); total+=bytes.length;
  }
  assert.equal(row.verifiedCommittedBytes,total); assert.equal(row.capture.committedBytes,total);
  return {bytes:total,frames:lines.length,payloadSHA256:sha.digest('hex')};
}
module.exports={verifyReadback};
