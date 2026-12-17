'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {baseline}=require('./payload-baseline.cjs');
const {verifyReadback}=require('./retained-readback.cjs');
const id='f5d34c41-2df2-488f-8934-af3462c2b2e1';
const chunks=[Buffer.alloc(50000, 0x51),Buffer.alloc(51000, 0xc0)];
const raw=chunks.map((b,i)=>({observation:i,bytes:b.toString('base64')}));
const journal=Buffer.from(raw.map(JSON.stringify).join('\n')+'\n');
const report={generatedAt:'first',captures:[{capture:{id,committedBytes:101000},captureComplete:true,verifiedCommittedBytes:101000,rawObservations:raw.map(r=>({...r,base64:r.bytes}))}]};
test('pin payload independently, not volatile wrapper',()=>{
 const expected=baseline(journal), retry=verifyReadback({...report,generatedAt:'retry'},journal,id);
 assert.equal(expected.bytes,101000);assert.equal(expected.frames,2);
 assert.equal(expected.payloadSHA256,createHash('sha256').update(Buffer.concat(chunks)).digest('hex'));
 assert.equal(retry.payloadSHA256,expected.payloadSHA256);
});
test('same length incorrect payload rejected',()=>{
 const bad=structuredClone(report);
 bad.captures[0].rawObservations[0].base64=Buffer.alloc(50000,0xff).toString('base64');
 assert.throws(()=>verifyReadback(bad,journal,id));
});
test('invalid base64 refused',()=>assert.throws(()=>baseline(Buffer.from('{"bytes":"YQ"}\n'))));
test('unterminated journal refused',()=>assert.throws(()=>baseline(journal.subarray(0,-1))));
test('empty payload refused',()=>assert.throws(()=>baseline(Buffer.from('{"bytes":""}\n'))));
test('changed journal changes independently pinned digest',()=>{
 const changed=Buffer.from(journal);changed[changed.indexOf(raw[0].bytes)] ^= 1;
 assert.notEqual(baseline(changed).payloadSHA256,baseline(journal).payloadSHA256);
});
