'use strict';
const states=['active','complete','incomplete'];
const results=['exit','transport-error','cancelled','uncertain-close','storage-error','timeout'];
function classify(fact){
    if(!fact||!['ok','refused'].includes(fact.catalog))return 'capture-probe-invalid';
    if(fact.catalog==='refused')return 'capture-catalog-refused';
    if(fact.count===0)return 'old-capture-absent';
    if(fact.count!==1)return 'old-capture-not-unique';
    if(!states.includes(fact.state))return 'old-capture-state-invalid';
    if(fact.state==='active')return 'old-capture-still-active';
    if(fact.result==='refused')return 'old-outcome-refused';
    if(fact.result==='missing')return 'old-outcome-missing';
    if(!results.includes(fact.result))return 'old-outcome-invalid';
    if(fact.result!=='transport-error')return 'old-outcome-'+fact.result;
    if(fact.zeroBytes!==true||fact.noExitCode!==true)return 'old-outcome-shape';
    return 'old-outcome-ready-readback-unverified';
}
async function readAfterLoss(page,command){
    // Only allowlisted states and booleans cross from this disposable profile.
    const fact=await page.evaluate(async command=>{
        const api=window.diagnosticHub.captureStorage;
        const r=await api({op:'page',limit:10});
        if(!r.ok)return {catalog:'refused'};
        const old=r.value.records.filter(x=>x.header.command===command&&x.header.transport==='ssh');
        if(old.length!==1)return {catalog:'ok',count:old.length===0?0:2};
        const row=old[0],state=['active','complete','incomplete'].includes(row.state)?row.state:'invalid';
        if(state==='active')return {catalog:'ok',count:1,state};
        const o=await api({op:'result',id:row.id});
        const kind=!o.ok?'refused':!o.value?'missing':
            ['exit','transport-error','cancelled','uncertain-close','storage-error','timeout'].includes(o.value.completion)?o.value.completion:'invalid';
        return {catalog:'ok',count:1,state,result:kind,
            zeroBytes:row.observedBytes===0&&row.committedBytes===0&&row.committedFrames===0,
            noExitCode:o.ok&&o.value?.exitCode===null};
    },command);
    return classify(fact);
}
module.exports={classify,readAfterLoss};
