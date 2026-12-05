'use strict';
const t=require('node:test'),a=require('node:assert/strict'),{sampleByRole}=require('./role-pss.cjs');
const rows=[{pid:10,start:'11',ppid:5},{pid:20,start:'21',ppid:10},{pid:30,start:'31',ppid:10},{pid:31,start:'32',ppid:10}];
const role=new Map([[10,'main'],[20,'renderer'],[30,'os-only'],[31,'os-only']]);
const inspect=p=>rows.find(x=>x.pid===p);
const sample=p=>({totalPssBytes:4096,anonPssBytes:p===30?null:1024,filePssBytes:2048,shmemPssBytes:1024});
t('fixed public roles, one read each, no process identifiers',()=>{
    const calls=[]; const x=sampleByRole(rows,role,inspect,p=>{calls.push(p);return sample(p)});
    a.deepEqual(calls,[10,20,30,31]);a.deepEqual(Object.keys(x),['main','renderer','electron-helper','os-only']);
    a.equal(x['os-only'].totalPssBytes,8192);a.equal(x['os-only'].anonPssBytes,null);
    a.equal(x['electron-helper'],null);a.equal(x.renderer.anonPssBytes,1024);
    a.ok(!JSON.stringify(x).includes('pid'));
});
t('disappearance withholds the whole comparable sample',()=>{
    a.equal(sampleByRole(rows,role,inspect,p=>{if(p===30)throw Object.assign(Error(),{code:'ENOENT'});return sample(p)}),null);
});
t('identity change, unknown role and absent renderer cannot pass',()=>{
    let n=0;
    a.throws(()=>sampleByRole(rows,role,p=>p===10&&++n===2?{...inspect(p),start:'99'}:inspect(p),sample));
    a.throws(()=>sampleByRole(rows,new Map(role).set(30,'hidden-path'),inspect,sample));
    a.throws(()=>sampleByRole(rows,new Map(role).set(20,'main'),inspect,sample));
});
