'use strict';
const t=require('node:test'),a=require('node:assert/strict');
const {admit,compare,readMain}=require('./main-memory.cjs');
const value={pid:41,heapTotal:400,heapUsed:300,external:200,arrayBuffers:100};
const roots=[{pid:41,start:'20'},{pid:56,start:'21'}];
t('returns only the four admitted counters and retains zero',()=>{
    const r=admit({...value,arrayBuffers:0},41);
    a.equal(r.arrayBuffers,0);a.ok(!('pid'in r));
});
t('untrusted shape, wrong PID, impossible heap and unsafe values fail',()=>{
    for(const option of [{pid:42},{heapUsed:401},{external:-1},{arrayBuffers:Infinity},{path:"secret"}])
        a.throws(()=>admit({...value,...option},41));
});
t('does not add overlapping counters or treat virtual heap as PSS',()=>{
    const before=admit(value,41),after=admit({...value,heapUsed:200,external:220,arrayBuffers:110},41);
    const r=compare(2048,4096,before,after);
    a.equal(r.mainAnonymousPssDelta,2048);
    a.equal(r.countersDelta.heapUsed,-100);
    a.equal(r.countersOverlap,true);a.equal(r.sameAccounting,false);
    a.equal(r.exactAnonymousAttribution,false);a.equal(r.leakVerified,false);
});
t('binds the main process and renderer before and after',async()=>{
    let count=0;
    const app={evaluate:async()=>value};
    a.equal((await readMain(app,roots,async()=>roots)).heapTotal,400);
    await a.rejects(readMain(app,roots,async()=>++count===1?roots:[{pid:41,start:'40'},roots[1]]));
});
