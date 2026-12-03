'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const span=33*1024**2, chunk=16384, repeats=2112;
const want='b5e8701486cce57d439e5a6f4c1a0ed99b997e71a4d64e8d0c54c3b5d8312508';
function exactFixture(records){
    assert.ok(Array.isArray(records)&&records.length<=5000);
    let received=0;
    const pieces=[];
    for(const row of records){
        if(row?.kind!=='observation')continue;
        assert.equal(typeof row.base64,'string');
        const part=Buffer.from(row.base64,'base64');
        assert.equal(part.toString('base64'),row.base64);
        received+=part.length;
        assert.ok(received<=span+2048,'oversize SSH framing');
        pieces.push(part);
    }
    const all=Buffer.concat(pieces,received);
    let start=-1;
    const delimiter=Buffer.concat([Buffer.alloc(chunk-2,81),Buffer.from('\r\n')]);
    start=all.indexOf(delimiter);
    assert.ok(start>=0&&start<=1024&&all.length-(start+span)>=0&&all.length-(start+span)<=1024,'fixture boundaries not present');
    const payload=all.subarray(start,start+span);
    assert.equal(payload.length,repeats*chunk);
    const digest=createHash('sha256').update(payload).digest('hex');
    assert.equal(digest,want);
    return {payloadBytes:payload.length,verifiedPayloadSHA256:digest,byteExact:true};
}
module.exports={exactFixture};
