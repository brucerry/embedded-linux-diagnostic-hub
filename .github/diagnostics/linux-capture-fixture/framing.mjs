import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {TextDecoder} from 'node:util';

// Handles only framing and integrity. A separate state machine must check
// timing, supported case coverage, exit, and process ownership.
export async function scanReceiptStream(source, consume, limits = {}) {
  const {lineBytes = 4096, totalBytes = 4 * 1024 * 1024, maxRows = 1024} = limits;
  for (const n of [lineBytes,totalBytes,maxRows]) assert(Number.isSafeInteger(n) && n > 0);
  assert(lineBytes <= totalBytes && totalBytes <= 4 * 1024 * 1024 && maxRows <= 1024);
  assert.equal(typeof consume,'function');
  const hash=createHash('sha256');
  const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
  const line=Buffer.alloc(lineBytes);
  let used=0, rows=0, bytes=0;
  for await (const raw of source) {
    assert(Buffer.isBuffer(raw),'Non-byte chunk');
    bytes+=raw.length;
    assert(bytes<=totalBytes,'Transcript byte limit exceeded');
    hash.update(raw);
    for(let pos=0; pos<raw.length;) {
      const newline=raw.indexOf(10,pos);
      const end=newline<0?raw.length:newline;
      assert(used+end-pos<=lineBytes,'Row byte limit exceeded');
      raw.copy(line,used,pos,end);
      used+=end-pos;
      if(newline<0) break;
      assert(used>0 && rows<maxRows,'Empty row or transcript row limit exceeded');
      const text=decoder.decode(line.subarray(0,used));
      const row=JSON.parse(text);
      assert(row && typeof row==='object' && !Array.isArray(row) &&
             JSON.stringify(row)===text,'Invalid receipt object or encoding');
      await consume(row,++rows);
      used=0;
      pos=newline+1;
    }
  }
  assert(used===0 && rows>0,'Partial or empty transcript');
  return Object.freeze({rows,bytes,sha256:hash.digest('hex'),qualificationVerified:false});
}
