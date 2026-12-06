'use strict';
const t=require('node:test'),a=require('node:assert/strict'),{crc32}=require('node:zlib');
const {audit,old,next}=require('./rearm-capture.cjs');
const frame=(stream,i,n,v)=>{const bytes=Array(n).fill(v);return {stream,observation:i,offset:0,totalBytes:n,bytes,crc32:crc32(Uint8Array.from(bytes)).toString(16).padStart(8,'0'),receivedAt:'2026-12-06T00:00:00Z'};};
const recovered=()=>({record:{id:'new',header:{command:next,transport:'ssh'},state:'complete',pendingObservation:null,observations:2,committedFrames:2,committedBytes:96,observedBytes:96},
    result:{completion:'exit',exitCode:0,truncated:false},frames:[frame('stdout',0,64,65),frame('stderr',1,32,66)]});
const lost=()=>({record:{id:'old',header:{command:old,transport:'ssh'},state:'incomplete',pendingObservation:null,observations:0,committedFrames:0,committedBytes:0,observedBytes:0},result:{completion:'transport-error',exitCode:null},frames:[]});
t('two distinct native capture outcomes',()=>{a.deepEqual(audit(lost(),old),{completion:'transport-error',bytes:0});a.deepEqual(audit(recovered(),next),{completion:'exit',bytes:96});});
for(const [label,mutate] of [
    ['wrong text bytes',r=>r.frames[0].bytes[1]=66],
    ['bad crc',r=>r.frames[1].crc32='00000000'],
    ['wrong stream',r=>r.frames[1].stream='stdout'],
    ['offset change',r=>r.frames[0].offset=1],
    ['stale command',r=>r.record.header.command=old],
    ['truncation',r=>r.result.truncated=true],
    ['missing completion',r=>r.result=null],
])t('rejects '+label,()=>{const r=recovered();mutate(r);a.throws(()=>audit(r,next));});
t('rejects loss presented as user Cancel',()=>{const r=lost();r.result.completion='cancelled';a.throws(()=>audit(r,old));});
