'use strict';
const a=require('node:assert/strict');
const names=['heapTotal','heapUsed','external','arrayBuffers'];
const limit=64*1024**3;
function admit(value,expectedPid){
    a.ok(value&&Object.getPrototypeOf(value)===Object.prototype);
    a.deepEqual(Object.keys(value).sort(),['pid',...names].sort());
    a.ok(Number.isSafeInteger(expectedPid)&&expectedPid>1);
    a.equal(value.pid,expectedPid);
    for(const n of names)a.ok(Number.isSafeInteger(value[n])&&value[n]>=0&&value[n]<=limit);
    a.ok(value.heapUsed<=value.heapTotal);
    return Object.fromEntries(names.map(name=>[name,value[name]]));
}
function compare(osBefore,osAfter,heapBefore,heapAfter){
    for(const n of [osBefore,osAfter])a.ok(Number.isSafeInteger(n)&&n>0&&n<=limit&&n%1024===0);
    return {mainAnonymousPssDelta:osAfter-osBefore,
        countersDelta:Object.fromEntries(names.map(n=>[n,heapAfter[n]-heapBefore[n]])),
        countersOverlap:true, sameAccounting:false, exactAnonymousAttribution:false, leakVerified:false};
}
async function readMain(app,expected,identity){
    const first=await identity();
    a.deepEqual(first,expected);
    const value=await app.evaluate(()=>{
        const {heapTotal,heapUsed,external,arrayBuffers}=process.memoryUsage();
        return {pid:process.pid,heapTotal,heapUsed,external,arrayBuffers};
    });
    const last=await identity();
    a.deepEqual(last,expected);
    return admit(value,expected[0].pid);
}
module.exports={admit,compare,readMain};
