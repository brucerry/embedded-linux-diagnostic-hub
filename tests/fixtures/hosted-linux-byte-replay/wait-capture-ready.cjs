'use strict';
const {performance}=require('node:perf_hooks');
const {setTimeout:sleep}=require('node:timers/promises');
// Explicitly await each readiness value. An async waitForFunction predicate is
// a truthy Promise before it resolves under Playwright 1.63.0.
async function waitCaptureReady(page,command,{timeout=15000,interval=100}={}){
    const deadline=performance.now()+timeout;
    let alarm;
    const expired=new Promise((_,reject)=>{
        alarm=setTimeout(()=>reject(Error('Native capture did not become ready')),timeout);
    });
    const poll=async()=>{
        while(performance.now()<deadline){
            const ready=await page.evaluate(async command=>{
                const api=window.diagnosticHub.captureStorage;
                const r=await api({op:'page',limit:10});
                if(!r.ok)throw Error('Native catalog refused');
                const rows=r.value.records.filter(x=>x.header.command===command&&x.header.transport==='ssh');
                if(rows.length>1)throw Error('Duplicate command capture');
                if(rows.length===0||rows[0].state==='active')return false;
                const outcome=await api({op:'result',id:rows[0].id});
                if(!outcome.ok)throw Error('Native result refused');
                return outcome.value!==null&&typeof outcome.value==='object' ? {record:rows[0],result:outcome.value} : false;
            },command);
            if(ready && typeof ready==='object' && typeof ready.record?.id==='string' && ready.result && typeof ready.result==='object')return ready;
            if(ready!==false)throw Error('Invalid native capture readiness');
            if(performance.now()<deadline)await sleep(interval);
        }
        throw Error('Native capture did not become ready');
    };
    try{return await Promise.race([poll(),expired]);}finally{clearTimeout(alarm);}
}
module.exports={waitCaptureReady};
