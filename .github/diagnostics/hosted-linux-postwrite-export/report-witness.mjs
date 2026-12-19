import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export function verifyNativeJsonReport(buffer,{id,bytes,sha256}) {
  assert(/^[a-f0-9-]{36}$/.test(id)&&Number.isSafeInteger(bytes)&&bytes>0&&/^[a-f0-9]{64}$/.test(sha256));
  const r=JSON.parse(buffer.toString('utf8'));
  assert.equal(r?.schemaVersion,3);
  assert.deepEqual(r?.summary,{captures:1,complete:1,incomplete:0,verifiedCommittedBytes:bytes});
  assert.equal(r.captures?.length,1);
  const c=r.captures[0];
  assert.equal(c.schemaVersion,3);assert.equal(c.capture?.id,id);assert.equal(c.capture?.committedBytes,bytes);
  assert.equal(c.captureComplete,true);assert.equal(c.verifiedCommittedBytes,bytes);
  assert(Array.isArray(c.rawObservations)&&c.rawObservations.length>0);
  const h=createHash('sha256');let size=0;
  for(const row of c.rawObservations){
    assert.equal(row.stream,'stdout');
    assert(typeof row.base64==='string'&&row.base64.length>0&&row.base64.length<=21848);
    const b=Buffer.from(row.base64,'base64');
    assert.equal(b.toString('base64'),row.base64);assert(b.length>0&&size+b.length<=bytes);
    h.update(b);size+=b.length;
  }
  assert.equal(size,bytes);assert.equal(h.digest('hex'),sha256);
  return {verifiedPayloadBytes:size};
}
