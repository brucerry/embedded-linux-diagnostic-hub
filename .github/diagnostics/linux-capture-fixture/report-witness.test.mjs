import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyNativeJsonReport} from './report-witness.mjs';
const value=Buffer.from('marker-not-plaintext-in-raw');
const id='a1111111-1111-4111-8111-111111111111',bytes=value.length,sha256=createHash('sha256').update(value).digest('hex');
const base=()=>({schemaVersion:3,summary:{captures:1,complete:1,incomplete:0,verifiedCommittedBytes:bytes},captures:[{schemaVersion:3,capture:{id,committedBytes:bytes},captureComplete:true,verifiedCommittedBytes:bytes,rawObservations:[{stream:'stdout',base64:value.toString('base64')}]}]});
test('valid base64 report has the exact raw payload',()=>assert.equal(verifyNativeJsonReport(Buffer.from(JSON.stringify(base())),{id,bytes,sha256}).verifiedPayloadBytes,bytes));
for(const key of ['wrong-id','wrong-data','wrong-stream','bad-base64','wrong-byte-count'])test(key,()=>{
 const r=base(),c=r.captures[0],row=c.rawObservations[0];
 if(key==='wrong-id')c.capture.id=id.replace(/^a/,'b');
 if(key==='wrong-data')row.base64=Buffer.alloc(bytes,42).toString('base64');
 if(key==='wrong-stream')row.stream='stderr';
 if(key==='bad-base64')row.base64+='=';
 if(key==='wrong-byte-count')c.verifiedCommittedBytes--;
 assert.throws(()=>verifyNativeJsonReport(Buffer.from(JSON.stringify(r)),{id,bytes,sha256}));
});
