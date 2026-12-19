import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import {BYTES,fixtureIdentity} from './payload.mjs';
export async function verifyCapturePayload(file, committed, complete) {
  const before=await stat(file);
  assert.ok(before.isFile() && before.size>0 && before.size<BYTES*2);
  const source=await readFile(file,'utf8');
  const after=await stat(file);
  assert.equal(after.ino,before.ino);assert.equal(after.size,before.size);
  assert.equal(after.mtimeMs,before.mtimeMs);assert.ok(source.endsWith('\n'));
  const hash=createHash('sha256');let bytes=0,frames=0;
  for(const line of source.trimEnd().split('\n')){
    const row=JSON.parse(line);
    assert.equal(row.stream,'stdout');
    const part=Buffer.from(row.bytes,'base64');assert.equal(part.toString('base64'),row.bytes);
    assert.ok(part.length>0 && bytes+part.length<=BYTES);
    bytes+=part.length;frames++;hash.update(part);
  }
  assert.equal(bytes,committed);
  const sha256=hash.digest('hex');
  if(complete){assert.equal(bytes,BYTES);assert.equal(sha256,fixtureIdentity().sha256);}
  return {bytes,frames,sha256};
}
