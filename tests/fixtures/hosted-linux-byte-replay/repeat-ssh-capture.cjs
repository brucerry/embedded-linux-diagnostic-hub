'use strict';
const a=require('node:assert/strict');
const stages=['clean-start','connect','interrupt','reconnect','recover','disconnect'];
const commands=['hub-fixture-rearm-old','hub-fixture-rearm-new'];
const captureId=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
async function catalog(page){
    const r=await page.evaluate(async()=>window.diagnosticHub.captureStorage({op:'page',limit:10}));
    a.equal(r.ok,true);
    a.equal(r.value.next,null);
    a.ok(Array.isArray(r.value.records)&&r.value.records.length<=2);
    return r.value.records;
}
async function clearOwnedCaptures(page){
    const rows=await catalog(page);
    a.equal(rows.length,commands.length);
    a.deepEqual(rows.map(r=>r.header.command).sort(),[...commands].sort());
    a.ok(rows.every(r=>captureId.test(r.id)&&r.header.transport==='ssh'&&r.state!=='active'));
    a.equal(new Set(rows.map(r=>r.id)).size,2);
    for(const {id} of rows){
        const response=await page.evaluate(id=>window.diagnosticHub.captureStorage({op:'delete',id}),id);
        a.equal(response.ok,true);
    }
    a.deepEqual(await catalog(page),[]);
}
async function repeatCapture({page,openPeer,replay,observe,collectGarbage,cycles=3}){
    a.ok(Number.isSafeInteger(cycles)&&cycles>=2&&cycles<=8);
    a.deepEqual(await catalog(page),[]);
    let initialIdentity;
    let helperObserved=false;
    const samples=[];
    const take=async(cycle,stage)=>{
        const rows=await observe();
        a.ok(rows.length>=2&&rows.length<=64);
        a.equal(new Set(rows.map(r=>r.pid)).size,rows.length);
        a.ok(rows.every(r=>Number.isSafeInteger(r.pid)&&r.pid>1&&/^[1-9]\d*$/.test(r.start)&&Number.isSafeInteger(r.rssBytes)&&r.rssBytes>0));
        helperObserved||=rows.some(x=>x.primary===false);
        const primaries=rows.filter(r=>r.primary).map(r=>[r.role,r.pid,r.start]).sort();
        a.deepEqual(primaries.map(r=>r[0]),['main','renderer']);
        initialIdentity??=primaries;
        a.deepEqual(primaries,initialIdentity,'main/renderer changed since first cycle');
        samples.push({cycle,stage,rows});
    };
    for(let cycle=1;cycle<=cycles;cycle++){
        await take(cycle,'before');
        const peer=await openPeer();
        const seen=[];
        try{
            const result=await replay(peer,async stage=>{
                a.equal(stage,stages[seen.length]);seen.push(stage);
            });
            a.deepEqual(seen,stages);
            a.deepEqual(result.lifecycle,{distinctGenerations:true,sameMainRendererLifetime:true,mainFrameNavigations:0});
            a.deepEqual(result.peer,{originalExecutions:1,recoveredExecutions:1,recoveredBytes:96,retired:true});
            a.deepEqual(result.oldCapture,{completion:'transport-error',bytes:0});
            a.deepEqual(result.newCapture,{completion:'exit',bytes:96});
            await take(cycle,'captures-saved');
        }finally{await peer.close();}
        await clearOwnedCaptures(page);
        if(collectGarbage)await collectGarbage();
        await take(cycle,'retired-and-cleared');
    }
    a.ok(helperObserved,'no Electron helper was observed');
    return {cycles,samples,mode:collectGarbage?'forced':'normal',helperObserved,reviewedLimitsApplied:false,
        fullMemoryQualification:false,releaseQualified:false};
}
module.exports={repeatCapture,clearOwnedCaptures};
