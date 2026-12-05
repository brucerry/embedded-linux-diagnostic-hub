'use strict';
const a=require('node:assert/strict');
const {first,second}=require('./console-cancel-peer.cjs');
function verifyRetained(report,arm,endpoint){
    a.ok(arm==='control'||arm==='cancel');
    a.equal(report.mode,'console');
    a.equal(report.format,'diagnostic-hub-console');
    a.equal(report.schema,2);
    a.equal(report.captures.length,1);
    const [{capture,records}]=report.captures;
    a.equal(capture.header.receiveTimeSource,'local-client');
    a.equal(capture.header.target.endpoint,endpoint);
    a.ok(records.length>0&&records.length<=256);
    const requests=records.filter(r=>r.kind==='segment-start'&&r.segment?.kind==='command');
    const outcomes=records.filter(r=>r.kind==='outcome');
    const expected=arm==='control'?[first,second]:[first];
    a.equal(requests.length,expected.length); a.equal(outcomes.length,expected.length);
    for(let i=0;i<expected.length;i++){
        const request=requests[i], outcome=outcomes[i], seg=request.segment;
        a.equal(seg.ordinal,i+1);
        a.equal(seg.requestBase64,Buffer.from(expected[i]+'\r').toString('base64'));
        a.ok(Number.isSafeInteger(request.sequence)&&Number.isSafeInteger(outcome.sequence));
        a.equal(outcome.index,request.index);
        a.ok(request.sequence<outcome.sequence);
        if(i>0)a.ok(outcomes[i-1].sequence<request.sequence);
        a.equal(outcome.completion,'prompt-observed');
        a.equal(outcome.exitCode,null);
    }
    return {retainedReasons:outcomes.map(r=>r.completion)};
}
module.exports={verifyRetained};
