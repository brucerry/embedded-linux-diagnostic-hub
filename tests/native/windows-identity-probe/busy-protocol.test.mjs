import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseBusyControls } from './busy-protocol.mjs';

const exe='C:\\Owned\\payload\\Diagnostic Hub.exe';
const target='C:\\Owned\\profile\\Diagnostic Hub.exe';
const foreign='C:\\Foreign\\Diagnostic Hub.exe';
const time='2026-12-23T01:02:03.1234567Z';
const self={pid:10, executable:exe, createdAt:time};
const encode=(s)=>s.split('').map(c=>c.charCodeAt(0).toString(16).padStart(4,'0')).join('');
const row=(pid=10,p=exe,createdAt=time)=>'HUBPI1 LIVE '+pid+' '+createdAt+' '+encode(p);
const packet=(...lines)=>({status:0,stdout:['HUBPB1',...lines,''].join('\r\n')});
const check=(x)=>parseBusyControls(x,self,exe,target);

test('exact local positive with independently unobserved exact negative, no release authority',()=>{
    assert.deepEqual(check(packet(row(),row(20,foreign))),
        {positiveObserved:true,negativeUnseen:true,releaseAcceptance:false});
    assert.equal(check(packet(row(10,exe.toUpperCase()))).positiveObserved,true);
});
test('partial, observed negative, missing or mismatched positive, malformed and unknown refuse',()=>{
    for (const x of [
      packet(), packet(row(20,foreign)), packet(row(),row(20,target)), packet(row(10,foreign)),
      packet(row(10,exe,time.replace('7Z','6Z'))), packet(row(10,exe,'2026-02-30T01:02:03.1234567Z')),
      packet(row(),row()), packet(row(20,foreign),row()),
      packet(row(),row(20,'C:\\Other\\foo.exe')),
      packet(row(),row(20,'C:\\a\\..\\b\\Diagnostic Hub.exe')),
      packet(row(),row(20,'C:\\a.\\Diagnostic Hub.exe')),
      packet(row(),row('020',foreign)), packet(row(),row(0,foreign)),
      {status:2,stdout:packet(row()).stdout}, {status:0,stdout:packet(row()).stdout.slice(0,-1)},
      {status:0,stdout:packet(row()).stdout+'\r\n'},
      packet(...Array.from({length:17},(_,i)=>row(10+i,exe))),
    ]) assert.throws(()=>check(x));
});
