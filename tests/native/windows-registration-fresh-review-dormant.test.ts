import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import path from 'node:path';
import {
    FreshReviewCapture,
    type ActualSingletonObservation,
} from './windows-registration-fresh-review-dormant.ts';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const root='C:\\Users\\fixture\\DiagnosticHub';
const appData='C:\\Users\\fixture\\AppData\\Roaming';
const payload={schemaVersion:1,version:'0.6.0',files:[{path:'Diagnostic Hub.exe',bytes:42}]};
const selected={startMenu:true,desktop:false,launch:false};
function example(candidate:unknown=payload) {
    const raw=JSON.stringify({root,digest:null,id:null,candidate:hash(JSON.stringify(candidate)),journal:null});
    const probe={root,state:'new',installedVersion:null as string|null,candidateVersion:'0.6.0',
        actions:['install'],reviewToken:hash(raw),needsRepair:false};
    const key=hash(path.win32.resolve(root).toLowerCase());
    const profile=path.win32.join(appData,'DiagnosticHub','setup-locks',key);
    const singleton:ActualSingletonObservation={acquiredKey:key,acquiredProfile:profile,appData,currentUserData:profile,held:true};
    return {raw,probe,singleton};
}
function setup(){
    const x=example(),store=new FreshReviewCapture();
    store.rememberOriginalProbe(x.probe,x.raw);return {...x,store};
}
test('original accepted fresh review, exact second payload, singleton and detached choices',()=>{
    const {store,probe,raw,singleton}=setup();
    const options={...selected};
    const x=store.accept(probe,'install',probe.reviewToken,true,payload,options,singleton);
    options.startMenu=false;
    assert.equal(x.reviewPreimage,raw);assert.equal(x.candidateDigest,hash(JSON.stringify(payload)));
    assert.equal(x.singletonKey,singleton.acquiredKey);assert.equal(x.choices.startMenu,true);
    assert(Object.isFrozen(x)&&Object.isFrozen(x.choices));
});
test('same outward review token but changed actual second candidate sticky refuses',()=>{
    const {store,probe,singleton}=setup();
    assert.throws(()=>store.accept(probe,'install',probe.reviewToken,true,{...payload,version:'changed'},selected,singleton));
    assert.throws(()=>store.accept(probe,'install',probe.reviewToken,true,payload,selected,singleton));
});
test('reject non-fresh or recovery probe, no later adoption',()=>{
    for(const state of ['owned','recovery']){
        const {raw,probe,singleton}=example(),store=new FreshReviewCapture();
        probe.state=state;store.rememberOriginalProbe(probe,raw);
        probe.state='new';
        assert.throws(()=>store.accept(probe,'install',probe.reviewToken,true,payload,selected,singleton));
        assert.throws(()=>store.rememberOriginalProbe(probe,raw));
    }
});
test('refuse nonfresh preimage even with matching hash or outward new',()=>{
    for(const bad of [{digest:'0'.repeat(64)},{id:'abc'},{journal:{phase:'candidate-active'}}]){
        const {probe}=example(),store=new FreshReviewCapture();
        const raw=JSON.stringify({root,digest:null,id:null,candidate:hash(JSON.stringify(payload)),journal:null,...bad});
        probe.reviewToken=hash(raw);assert.throws(()=>store.rememberOriginalProbe(probe,raw));
    }
});
test('wrong action or consent or token sticky refuses',()=>{
    for(const [action,consent,wrong] of [['repair',true,false],['install',false,false],['install',true,true]] as const){
        const {store,probe,singleton}=setup();
        assert.throws(()=>store.accept(probe,action,wrong?'0'.repeat(64):probe.reviewToken,consent,payload,selected,singleton));
    }
});
test('only same original probe identity, no duplicate or altered capture',()=>{
    const {store,probe,raw,singleton}=setup();
    assert.throws(()=>store.accept({...probe},'install',probe.reviewToken,true,payload,selected,singleton));
    assert.throws(()=>store.rememberOriginalProbe(probe,raw));
    probe.actions.push('repair');
    assert.throws(()=>store.accept(probe,'install',probe.reviewToken,true,payload,selected,singleton));
});
test('actual singleton must be same key/profile and still held',()=>{
    for(const bad of [{held:false},{acquiredKey:'0'.repeat(64)},
        {acquiredProfile:appData},{currentUserData:appData},{appData:'C:\\Other'}]){
        const {store,probe,singleton}=setup();
        assert.throws(()=>store.accept(probe,'install',probe.reviewToken,true,payload,selected,{...singleton,...bad}));
    }
});
test('canonical private review only, not reordered or caller-substituted bytes',()=>{
    const variants=[JSON.stringify({root,id:null,digest:null,candidate:hash(JSON.stringify(payload)),journal:null}),
        example().raw+' ',example().raw.replace(root.replace(/\\/g,'\\\\'),'C:\\\\Other')];
    for(const raw of variants){
        const {probe}=example(),store=new FreshReviewCapture();
        probe.reviewToken=hash(raw);assert.throws(()=>store.rememberOriginalProbe(probe,raw));
    }
});
test('choice data only, no extras or getter invocation',()=>{
    for(const choices of [{...selected,extra:true},{...selected,[Symbol('extra')]:true}]){
        const {store,probe,singleton}=setup();
        assert.throws(()=>store.accept(probe,'install',probe.reviewToken,true,payload,choices,singleton));
    }
    const {store,probe,singleton}=setup(),choices={...selected};
    let getter=false;
    Object.defineProperty(choices,'desktop',{enumerable:true,get(){getter=true;return false}});
    assert.throws(()=>store.accept(probe,'install',probe.reviewToken,true,payload,choices,singleton));
    assert.equal(getter,false);
});
test('second private probe and actual payload checked once before eventual admission',()=>{
    const {store,probe,singleton}=setup();
    const x=store.accept(probe,'install',probe.reviewToken,true,payload,selected,singleton);
    const y=example();store.rememberOriginalProbe(y.probe,y.raw);
    assert.throws(()=>store.recheck({...x},y.probe,payload,y.singleton));
    store.recheck(x,y.probe,payload,y.singleton);
    const z=example();store.rememberOriginalProbe(z.probe,z.raw);
    assert.throws(()=>store.recheck(x,z.probe,payload,z.singleton));
});
test('delayed payload or singleton drift after original accepted review',()=>{
    for(const bad of ['payload','singleton','review']){
        const {store,probe,singleton}=setup();
        const x=store.accept(probe,'install',probe.reviewToken,true,payload,selected,singleton);
        const y=example(bad==='review'?{...payload,version:'other'}:payload);
        store.rememberOriginalProbe(y.probe,y.raw);
        assert.throws(()=>store.recheck(x,y.probe,bad==='payload'?{...payload,version:'other'}:payload,
            bad==='singleton'?{...y.singleton,held:false}:y.singleton));
    }
});
