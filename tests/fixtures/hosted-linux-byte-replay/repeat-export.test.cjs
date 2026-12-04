'use strict';
const test=require('node:test'), a=require('node:assert/strict');
const {runRepeatedExport}=require('./repeat-export.cjs');

function fixture(mode) {
    const calls=[];
    const mark=(s,value)=>async()=>{calls.push(s);return value;};
    const gc=mode==='forced'?'function':'undefined';
    return {calls,hooks:{
        inspectGc:mark('preflight',{main:gc,renderer:gc}),
        async cycle(n){calls.push('cycle'+n);return {captureId:'test-'+n,captureDeleted:true,exportUnchanged:true};},
        returnOverview:mark('overview'),settle:mark('settle'),forceMainGc:mark('main'),
        forceRendererGc:mark('renderer'),checkpoint:mark('checkpoint',[100,200])
    }};
}
for(const mode of ['normal','forced'])test(mode+' uses two independent cycles in order',async()=>{
    const {calls,hooks}=fixture(mode);const x=await runRepeatedExport(mode,hooks);
    const seq=['overview','settle',...(mode==='forced'?['main','renderer']:[]),'checkpoint'];
    a.deepEqual(calls,['preflight','cycle1',...seq,'cycle2',...seq]);
    a.deepEqual(x.cycles.map(c=>c.ordinal),[1,2]);a.equal(x.reviewedLimitsApplied,false);
});
test('mode mismatch fails before capture',async()=>{
    const {calls,hooks}=fixture('normal');await a.rejects(runRepeatedExport('forced',hooks),/availability/);
    a.deepEqual(calls,['preflight']);
});
test('repeated capture ID fails before second settle',async()=>{
    const {calls,hooks}=fixture('normal');const cycle=hooks.cycle;hooks.cycle=()=>cycle(1);
    await a.rejects(runRepeatedExport('normal',hooks),/identity reused/);
    a.deepEqual(calls,['preflight','cycle1','overview','settle','checkpoint','cycle1']);
});
test('an unverified export cannot reach the checkpoint',async()=>{
    const {calls,hooks}=fixture('normal');const cycle=hooks.cycle;
    hooks.cycle=async n=>({...await cycle(n),exportUnchanged:false});
    await a.rejects(runRepeatedExport('normal',hooks),/false/);a.deepEqual(calls,['preflight','cycle1']);
});
test('failed renderer GC cannot yield a forced-mode checkpoint',async()=>{
    const {calls,hooks}=fixture('forced');
    hooks.forceRendererGc=async()=>{calls.push('renderer');throw Error('CDP failure');};
    await a.rejects(runRepeatedExport('forced',hooks),/CDP failure/);
    a.deepEqual(calls,['preflight','cycle1','overview','settle','main','renderer']);
});
test('zero RSS fails closed',async()=>{
    const {hooks}=fixture('normal');hooks.checkpoint=async()=>[100,0];
    await a.rejects(runRepeatedExport('normal',hooks),/RSS/);
});
