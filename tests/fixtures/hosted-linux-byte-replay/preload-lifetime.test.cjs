'use strict';
const t=require('node:test'),a=require('node:assert/strict');
const {createLifetimeLedger}=require('./preload-lifetime.cjs');
const main={pid:11,start:'200'},renderer={pid:12,start:'201'};
const cases=[['connected','old'],['server-loss',''],['reconnected','new'],['disconnected','']];
const snap=(generation)=>({main,renderer,generation,urlProtocol:'app:',frameNavigations:0});
t('old native generation clears, new one re-arms in same process lifetime',()=>{
    const x=createLifetimeLedger({main,renderer});
    for(const [state,g] of cases)x.record(state,snap(g));
    a.deepEqual(x.finish(),{distinctGenerations:true,sameMainRendererLifetime:true,mainFrameNavigations:0});
});
for(const [label,idx,changes] of [
    ['same generation',2,{generation:'old'}],
    ['before-loss generation still armed',1,{generation:'old'}],
    ['second generation missing',2,{generation:''}],
    ['new generation not retired',3,{generation:'new'}],
    ['renderer PID reused',2,{renderer:{pid:12,start:'301'}}],
    ['browser instead of package',0,{urlProtocol:'http:'}],
    ['renderer navigated with same PID',2,{frameNavigations:1}],
]) t('refuses '+label,()=>{
    const x=createLifetimeLedger({main,renderer});
    a.throws(()=>cases.forEach(([state,g],i)=>x.record(state,{...snap(g),...i===idx&&changes})));
});
t('partial recording cannot qualify',()=>a.throws(()=>createLifetimeLedger({main,renderer}).finish()));
