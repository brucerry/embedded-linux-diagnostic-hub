import a from 'node:assert/strict';
import test from 'node:test';
import {decodeNativeJournalBytes} from '../electron/capture-store';
import {base64Bytes} from '../shared/capture-store';

function check(value:unknown){
 const result=(decode:(x:unknown)=>Uint8Array)=>{
  try{const o=decode(value);a.equal(Object.getPrototypeOf(o),Uint8Array.prototype);return {ok:true,bytes:Array.from(o)};}
  catch(e){return {ok:false,code:(e as {code?:string}).code,message:(e as Error).message};}
 };
 a.deepEqual(result(decodeNativeJournalBytes),result(base64Bytes as (v:unknown)=>Uint8Array));
}
test('native journal decoder agrees with canonical shared rules',()=>{
 let seed=0x1472913;
 const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed>>>24;};
 for(let i=0;i<2048;i++){const input=Buffer.from(Array.from({length:i%65},rand));check(input.toString('base64'));}
 for(let len=16379;len<=16390;len++)check(Buffer.from(Array.from({length:len},rand)).toString('base64'));
 for(const s of [null,0,[],{},'A===','AA==\n','_w==','A A=','A','AA','AAA','Zm9v==','AB==','AAB=','éAAA','====','/w==\r\n'])check(s);
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
 for(const a of alphabet)for(const b of alphabet)check(a+b+'==');
 for(const a of alphabet)check('AA'+a+'=');
 const first=decodeNativeJournalBytes('AQID'),second=decodeNativeJournalBytes('AQID');
 first[0]=100;a.deepEqual(second,new Uint8Array([1,2,3]));
});
