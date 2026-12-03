'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {exactFixture}=require('./exact-bulk.cjs');
const chunk=Buffer.alloc(16384,81);chunk[16382]=13;chunk[16383]=10;
const framing=Buffer.from('fixture:/root# \r\n');
const stream=Buffer.concat([framing,...Array(2112).fill(chunk),framing]);
const records=(value)=>{
 const out=[];for(let i=0;i<value.length;i+=15533)
   out.push({kind:'observation',base64:value.subarray(i,i+15533).toString('base64')});
 return out;
};
test('checks exact bytes across observation boundaries while excluding framing',()=>{
 assert.equal(exactFixture(records(stream)).payloadBytes,33*1024**2);
});
test('refuses a missing or same-size corrupted payload',()=>{
 assert.throws(()=>exactFixture(records(stream.subarray(0,-16384))));
 const wrong=Buffer.from(stream);wrong[framing.length+110000]=80;
 assert.throws(()=>exactFixture(records(wrong)));
});
