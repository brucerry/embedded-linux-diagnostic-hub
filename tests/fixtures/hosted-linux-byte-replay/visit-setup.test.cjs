'use strict';
const t=require('node:test'),a=require('node:assert/strict');
const {action,visitConfigured}=require('./reuse-setup.cjs');
t('only initial cycle configures; visits do not edit fields',async()=>{
 a.deepEqual([1,2,3].map(i=>action('visit',i)),['configure','navigate','navigate']);
 const changes=[];let current='Review';
 const entries=['Connection','Commands','Timing','Review'].map(name=>({name,async click(){changes.push(name);current=name}}));
 const nav={getByRole:(role,{name})=>{a.equal(role,'button');const row=entries.find(x=>name.test(x.name));a.ok(row);return row}};
 const run={name:'Run once',async click(){a.equal(current,'Review');changes.push('Run once')}};
 const page={getByRole:(role)=>{a.equal(role,'region');return {getByRole:(role,{name})=>role==='navigation'?nav:(a.equal(name,'Run once'),run)}}};
 const expect=x=>({async toBeEnabled(){a.ok(x)},async toHaveAttribute(k,v){a.equal(k,'aria-current');a.equal(v,'step');a.equal(current,x.name)}});
 const marks=[];
 await visitConfigured(page,expect,s=>marks.push(s));
 a.deepEqual(changes,['Connection','Commands','Timing','Review','Run once']);
 a.deepEqual(marks,['configured-nav-connection','configured-nav-commands','configured-nav-timing','configured-nav-review','new-run-clicked']);
});
