import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { frame, COUNT, FRAME, BYTES, NEEDLE, fixtureIdentity } from './payload.mjs';
let occurrences=0,bytes=0; const h=createHash('sha256');
for(let i=0;i<COUNT;i++){
  const val=frame(i);
  assert.equal(val.length,FRAME); assert.equal(val[FRAME-1],10);
  assert.equal(val.includes(NEEDLE),i===COUNT-1);
  occurrences+=Number(val.includes(NEEDLE));bytes+=val.length;h.update(val);
}
assert.throws(()=>frame(-1),RangeError);
assert.throws(()=>frame(COUNT),RangeError);
assert.equal(occurrences,1);assert.equal(bytes,33*1024*1024);assert.equal(bytes,BYTES);
const identity=fixtureIdentity();
assert.equal(identity.sha256,h.digest('hex'));
console.log(JSON.stringify({...identity,productRuntime:false}));
