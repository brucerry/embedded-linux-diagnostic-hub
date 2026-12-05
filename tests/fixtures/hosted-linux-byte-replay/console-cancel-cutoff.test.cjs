'use strict';
const {test}=require('node:test'), {strict:a}=require('node:assert');
const {drive, delayMs, delayLabel, cancelLabel, finishLabel}=require('./console-cancel-cutoff.cjs');
function fixture(arm, defect) {
    let time=defect==='late' ? 10000 : 1400, clicked=0, phase=0;
    const pre=[{name:'opened',ms:1000},{name:'first-ack',ms:1200}];
    const good=arm==='control' ? [...pre,{name:'second-ack',ms:9205},{name:'closed',ms:9380}] : [...pre,{name:'closed',ms:1600}];
    const status={}, btn={click:async()=>{clicked++;if(defect==='slow-click')time=9250;}};
    const page={locator:s=>(a.equal(s,'.automation-state'),status),getByRole:(role,q)=>(a.equal(role,'button'),a.equal(q.name,'Cancel run'),btn)};
    const expect=(x)=>({toHaveText:async e=>{a.equal(x,status); const seen=phase++===0?delayLabel:arm==='cancel'?cancelLabel:finishLabel; if(e instanceof RegExp)a.match(seen,e);else a.equal(e,seen);},toHaveCount:async e=>{a.equal(x,btn);a.equal(e,0);}});
    const host={now:()=>time, events:()=>phase<2?pre:(defect==='stray'?[...pre,{name:'second-ack',ms:9230},{name:'closed',ms:9400}]:good), sleepUntil:async t=>{if(defect!=='early')time=t;}};
    return {promise:drive(page,expect,host,arm),clicks:()=>clicked};
}
test('control passes both acknowledgements and does not click',async()=>{const f=fixture('control');a.equal((await f.promise).serverEvents.length,4);a.equal(f.clicks(),0);});
test('Cancel is bracketed before earliest send and observed after latest due time',async()=>{const f=fixture('cancel');const r=await f.promise;a.equal(f.clicks(),1);a.deepEqual(r.timeline,{firstReceipt:1200,delayObserved:1400,cancelRequest:1400,secondEligibleEarliest:1200+delayMs,secondEligibleLatest:1400+delayMs,lastObserved:1400+delayMs+1000});});
for(const defect of ['late','slow-click','stray','early'])test('refuses '+defect,async()=>{const f=fixture('cancel',defect);await a.rejects(f.promise);if(defect==='late')a.equal(f.clicks(),0);});
