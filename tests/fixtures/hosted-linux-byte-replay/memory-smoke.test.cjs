'use strict';
const {test}=require('node:test');
const a=require('node:assert/strict');
const {sampleStableMain}=require('./memory-smoke.cjs');
const id={pid:123,startTick:'42'};
const stat=(birth='42',state='S')=>'123 (test ) child) '+[state,...Array(18).fill('0'),birth].join(' ');
test('three samples each bracketing kernel PID identity',async()=>{
    const paths=[]; const read=async path=>{paths.push(path);return path.endsWith('/stat')?stat():'VmRSS:\t100 kB\n'};
    a.equal(await sampleStableMain(id,read,async()=>{}),3);
    a.deepEqual(paths,Array.from({length:3},()=>['/proc/123/stat','/proc/123/status','/proc/123/stat']).flat());
});
test('refuses replacement during a sample',async()=>{
    let hits=0;
    await a.rejects(sampleStableMain(id,async p=>p.endsWith('/stat')?stat(++hits===2?'43':'42'):'VmRSS: 100 kB',async()=>{}));
});
test('refuses a dead process or missing RSS',async()=>{
    await a.rejects(sampleStableMain(id,async()=>stat('42','Z'),async()=>{}));
    await a.rejects(sampleStableMain(id,async p=>p.endsWith('/stat')?stat():'Name: test',async()=>{}));
});
