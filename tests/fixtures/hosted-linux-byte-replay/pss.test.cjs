'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {parseRollup,sample}=require('./pss.cjs');
const head='00400000-00700000 ---p 00000000 00:00 0 [rollup]\n';
test('counts only exact Pss in rollup, not RSS, Pss_Anon or swap',()=>{
    a.equal(parseRollup(head+'Rss: 400 kB\nPss: 289 kB\nPss_Anon: 40 kB\nSwapPss: 10 kB\n'),289*1024);
    a.equal(parseRollup(head+'Pss: 0 kB\n'),0);
    for(const d of ['','Pss: 2 B','Pss: -1 kB','Pss: 1 kB\nPss: 2 kB','Pss: 99999999999999999999999 kB'])
        a.throws(()=>parseRollup(head+d));
});
test('tracks only admitted PIDs and rejects identity drift or partial totals',()=>{
    const xs=[{pid:34,ppid:1,start:'50'},{pid:60,ppid:34,start:'60'}];
    const f=p=>xs.find(x=>x.pid===p);
    a.deepEqual(sample(xs,f,p=>p===34?1024:2048),{kind:'observed',totalPssBytes:3072,count:2});
    a.deepEqual(sample(xs,f,p=>{if(p===60)throw Object.assign(Error(),{code:'EPERM'});return 1024}),
        {kind:'unavailable',totalPssBytes:null,count:2});
    let n=0;
    a.throws(()=>sample(xs,p=>n++===1?{...f(p),start:'51'}:f(p),()=>1024));
    a.throws(()=>sample([xs[0],xs[0]],f,()=>1024));
});
test('live observation is scoped to the test process if the sandbox exposes the kernel file',t=>{
    const fs=require('node:fs');
    const p=process.pid;
    const get=pid=>{
        a.equal(pid,p);
        const s=fs.readFileSync('/proc/self/stat','utf8'), x=s.slice(s.lastIndexOf(')')+2).trim().split(/ +/);
        return {pid,ppid:+x[1],start:x[19]};
    };
    const s=sample([get(p)],get);
    if(s.kind==='unavailable')return t.skip('smaps_rollup unavailable in this sandbox');
    a.ok(s.totalPssBytes>0);
});
