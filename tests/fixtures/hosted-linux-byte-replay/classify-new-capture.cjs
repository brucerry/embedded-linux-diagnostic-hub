'use strict';
function classify(f) {
    if(!f || !['refused','ok'].includes(f.catalog)) return 'new-probe-invalid';
    if(f.catalog==='refused') return 'new-catalog-refused';
    if(f.count===0) return 'new-capture-absent';
    if(f.count!==1) return 'new-capture-not-unique';
    if(f.state==='active') return 'new-capture-still-active';
    if(!['complete','incomplete'].includes(f.state)) return 'new-capture-state-invalid';
    if(!['exit','transport-error','cancelled','timeout','uncertain-close','storage-error','missing','refused'].includes(f.outcome)) return 'new-outcome-invalid';
    if(f.outcome!=='exit') return 'new-outcome-'+f.outcome;
    if(f.exitZero!==true) return 'new-exit-nonzero';
    if(f.captureComplete!==true) return 'new-capture-incomplete';
    if(f.rawCountsMatch!==true) return 'new-byte-count-mismatch';
    return 'new-outcome-ready-frame-audit-failed';
}
async function diagnoseNew(page,command) {
    return classify(await page.evaluate(async command=>{
        const call=x=>window.diagnosticHub.captureStorage(x);
        const page=await call({op:'page',limit:10});
        if(!page.ok) return {catalog:'refused'};
        const matches=page.value.records.filter(x=>x.header.command===command&&x.header.transport==='ssh');
        if(matches.length!==1) return {catalog:'ok',count:matches.length===0?0:2};
        const row=matches[0],r=await call({op:'result',id:row.id});
        return {catalog:'ok',count:1,state:row.state,outcome:r.ok?r.value?.completion??'missing':'refused',
            exitZero:r.ok&&r.value?.exitCode===0,captureComplete:row.state==='complete'&&r.ok&&r.value?.truncated===false,
            rawCountsMatch:row.committedBytes===96&&row.observedBytes===96&&row.committedFrames>=2&&row.pendingObservation===null};
    },command));
}
module.exports={classify,diagnoseNew};
