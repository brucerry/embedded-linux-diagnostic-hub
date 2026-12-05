'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {verifyRetained}=require('./console-cancel-retained.cjs'),{first,second}=require('./console-cancel-peer.cjs');
const endpoint='127.0.0.1:38201';
function data(arm){
    return {mode:'console',format:'diagnostic-hub-console',schema:2,captures:[{capture:{header:{receiveTimeSource:'local-client',target:{endpoint}}},
        records:(arm==='control'?[first,second]:[first]).flatMap((s,i)=>[
            {kind:'segment-start',sequence:3*i+1,index:i,segment:{kind:'command',ordinal:i+1,requestBase64:Buffer.from(s+'\r').toString('base64')}},
            {kind:'outcome',sequence:3*i+2,index:i,completion:'prompt-observed',exitCode:null}
        ])}]};
}
for(const arm of ['control','cancel'])test(arm+' matches exact commands, count and outcome',()=>a.deepEqual(verifyRetained(data(arm),arm,endpoint).retainedReasons,arm==='control'?['prompt-observed','prompt-observed']:['prompt-observed']));
for(const [label,mutate] of [
    ['foreign peer',x=>{x.captures[0].capture.header.target.endpoint='127.0.0.1:7000';}],
    ['gateway report',x=>{x.captures[0].capture.header.receiveTimeSource='gateway';}],
    ['unexpected second result',x=>{x.captures[0].records=data('control').captures[0].records;}],
    ['fabricated exit code',x=>{x.captures[0].records[1].exitCode=0;}],
    ['outcome from another command',x=>{x.captures[0].records[1].index=5;}],
    ['unconfirmed prompt',x=>{x.captures[0].records[1].completion='timeout';}]
])test('refuses '+label,()=>{const d=data('cancel');mutate(d);a.throws(()=>verifyRetained(d,'cancel',endpoint));});
