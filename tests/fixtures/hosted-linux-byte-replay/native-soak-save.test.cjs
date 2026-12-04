'use strict';
const t=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {makeCycle}=require('./native-soak-save.cjs');
const fixture=(id)=>({captureId:id,sampleBytes:1048576,dialogInvocations:3,priorExportUnchanged:true,
    refusedWithNoPartialFile:true,journalRestored:true,retryVerified:true,captureDeleted:true});
const mk=t=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'native-save-case-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d};
const out=d=>{fs.writeFileSync(path.join(d,'capture-1.json'),'one');fs.writeFileSync(path.join(d,'capture-3.json'),'two')};
t('100 deterministic Save cycles reuse only retired private filenames, with no gate claim',async t=>{
    const d=mk(t);let i=0;const cycle=makeCycle(d,async()=>{out(d);return fixture('id-'+(++i))});
    for(let n=1;n<=100;n++){
        const r=await cycle({ordinal:n});
        a.equal(r.ordinal,n);a.equal(r.exportedBytes,6);a.equal(r.coverageCredit,false);
        a.ok(r.exportDigests.every(h=>/^[a-f0-9]{64}$/.test(h)));a.deepEqual(fs.readdirSync(d),[]);
    }
});
t('failed attempt cannot leave a saved path, follow a link, or progress after one failure',async t=>{
    const d=mk(t);const x=makeCycle(d,async()=>{out(d);fs.symlinkSync('capture-1.json',path.join(d,'capture-2.json'));return fixture('id-1')});
    await a.rejects(x({ordinal:1}));await a.rejects(x({ordinal:1}));a.equal(fs.readdirSync(d).length,3);
    const other=mk(t);
    const y=makeCycle(other,async()=>{out(other);return {...fixture('id-1'),dialogInvocations:2}});
    await a.rejects(y({ordinal:1}));a.equal(fs.readdirSync(other).length,2);
});
t('refuses replayed capture identity, aborted admission and overlapping calls',async t=>{
    const d=mk(t);let unblock;
    const wait=new Promise(r=>unblock=r);
    const cycle=makeCycle(d,async()=>{await wait;out(d);return fixture('same-capture')});
    const existing=cycle({ordinal:1});await a.rejects(cycle({ordinal:1}));unblock();await existing;
    await a.rejects(cycle({ordinal:2}));
    const c=new AbortController();c.abort();
    const y=makeCycle(mk(t),async()=>{throw Error('should not be invoked')});
    await a.rejects(y({ordinal:1,signal:c.signal}),{name:'AbortError'});
});
