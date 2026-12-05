'use strict';
const a=require('node:assert/strict');
const {test}=require('node:test');
const {prepare}=require('./console-cancel-prepare.cjs');
function ui(defect) {
    const calls=[];
    const make=(scope,key)=>({
        key,scope,
        getByRole:(role,{name})=>make(role,typeof name==='string'?name:(a.equal(name.test('4Review & Run'),name.test('4 Review & Run')),name.source)),
        getByLabel:name=>make('label',name),
        locator:s=>make('css',s),
        first:()=>make(scope,key),
        fill:async()=>{},
        click:async()=>{a.notEqual(key,'Read fingerprint');calls.push(key);},
        selectOption:async()=>{},
        count:async()=>0,
    });
    const expect=x=>({
        toHaveText:async text=>{
            if(x.key==='strong')a.equal(text,defect==='target'?'127.0.0.1:33002':'127.0.0.1:33001');
            if(x.key==='.host-fingerprint code')a.equal(text,defect==='key'?'other-key':'expected-key');
        },
        toHaveCount:async count=>a.equal(count,0),
        not:{toBeVisible:async()=>{}},toBeEnabled:async()=>{},
    });
    expect.poll=()=>({toBe:async()=>{}});
    const p=prepare(make('page','page'),expect,{port:33001,account:'fixture',password:'disposable',fingerprint:'expected-key',readyForArm:true},()=>{});
    return {p,calls};
}
test('direct desktop flow uses native Trust and the exact Review & Run label',async()=>{
    const {p,calls}=ui();await p;
    a.ok(calls.indexOf('Connect via SSH')<calls.indexOf('Trust device'));
    a.ok(calls.some(x=>x.endsWith('Review & Run$')));
});
for(const defect of ['key','target'])test('refuses mismatched '+defect+' before native Trust',async()=>{
    const {p,calls}=ui(defect);await a.rejects(p);a.ok(!calls.includes('Trust device'));
});
