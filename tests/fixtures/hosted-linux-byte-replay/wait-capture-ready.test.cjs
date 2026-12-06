'use strict';
const t=require('node:test'),a=require('node:assert/strict');
const {waitCaptureReady}=require('./wait-capture-ready.cjs');
const opts={timeout:500,interval:1};
t('native readiness awaits false, false, then pinned result',async()=>{
    let calls=0;await waitCaptureReady({evaluate:async()=>++calls===3?{record:{id:'fixture'},result:{completion:'exit'}}:false},'fixed',opts);a.equal(calls,3);
});
t('stalled IPC is bounded without concurrent reads',async()=>{
    let calls=0;const page={evaluate:()=>{calls++;return new Promise(()=>{});}};
    await a.rejects(waitCaptureReady(page,'fixed',{timeout:25,interval:1}),/did not become ready/);
    a.equal(calls,1);
});
t('malformed readiness and refusal fail closed',async()=>{
    await a.rejects(waitCaptureReady({evaluate:async()=>({})},'fixed',opts),/Invalid native/);
    await a.rejects(waitCaptureReady({evaluate:async()=>{throw Error('Native result refused');}},'fixed',opts),/Native result refused/);
});
t('production predicate waits for row creation, seal, and outcome',async()=>{
    let polls=0,results=0;
    global.window={diagnosticHub:{captureStorage:async x=>{
        if(x.op==='page'){
            polls++;return {ok:true,value:{records:polls===1?[]:[{id:'fixture',header:{transport:'ssh',command:'fixed'},state:polls===2?'active':'complete'}]}};
        }
        a.equal(x.op,'result');results++;return {ok:true,value:results===1?null:{completion:'exit'}};
    }}};
    try{await waitCaptureReady({evaluate:(fn,x)=>fn(x)},'fixed',opts);a.equal(polls,4);a.equal(results,2);}
    finally{delete global.window;}
});
