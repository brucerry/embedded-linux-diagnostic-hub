'use strict';
const a=require('node:assert/strict'),{procSample}=require('./memory-pilot.cjs');
const types=new Map([['Browser','main'],['Tab','renderer'],['GPU','gpu'],
    ['Utility','utility'],['Zygote','zygote'],['Sandbox helper','sandbox-helper'],['Pepper Plugin','pepper'],['Pepper Plugin Broker','pepper-broker']]);
function admit(rows,main,renderer) {
    a.ok(Array.isArray(rows)&&rows.length>=2&&rows.length<=64);
    a.notEqual(main,renderer);
    const seen=new Set();
    return rows.map(({pid,type,creationTime})=>{
        a.ok(Number.isSafeInteger(pid)&&pid>1&&!seen.has(pid));
        seen.add(pid);
        a.ok(typeof type==='string'&&type.length>0&&type.length<=80);
        a.ok(Number.isFinite(creationTime)&&creationTime>0,'Missing Electron process lifetime');
        const role=types.get(type)??'unclassified';
        if(pid===main) a.equal(role,'main');
        if(pid===renderer) a.equal(role,'renderer');
        if(role==='main') a.equal(pid,main);
        return {pid,role,creationTime,primary:pid===main||pid===renderer};
    }).sort((l,r)=>l.pid-r.pid);
}
async function observeHelpers(snapshot,{main,renderer},sample=procSample) {
    const rows=admit(await snapshot(),main,renderer);
    a.ok(rows.some(x=>x.pid===main)&&rows.some(x=>x.pid===renderer));
    const sampled=rows.map(({pid,role,creationTime,primary})=>{
        const internal=sample(pid);
        a.match(internal.start,/^[1-9][0-9]*$/);
        a.ok(Number.isSafeInteger(internal.rssBytes)&&internal.rssBytes>0);
        return {pid,role,creationTime,primary,start:internal.start,rssBytes:internal.rssBytes};
    });
    a.deepEqual(admit(await snapshot(),main,renderer),rows,
        'Application-reported processes or roles changed across observation');
    for(const row of sampled) {
        a.equal(sample(row.pid,row.start).start,row.start,'Process lifetime changed after role readback');
    }
    return {sampled,scope:'electron-reported-app-processes',allDescendantsVerified:false,
        reviewedLimitsApplied:false,fullMemoryQualification:false};
}
module.exports={observeHelpers};
