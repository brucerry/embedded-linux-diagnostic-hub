import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {createProductNative} from './fixtures/memory-product-native-host';
import {exerciseProductSerial} from './fixtures/memory-product-ui';

assert.equal(process.platform,'darwin');
assert.equal(process.arch,'arm64');
assert.equal(process.env.HUB_PRIVATE_CANDIDATE_NATIVE_RUN,'1');
const runner=await fs.realpath(process.env.RUNNER_TEMP??'');
const root=await fs.realpath(process.env.HUB_PRIVATE_CANDIDATE_WARMUP??'');
assert.equal(path.dirname(root),runner);
assert.match(path.basename(root),/^\.hub-candidate-warmup-[a-zA-Z0-9]+$/);
const profile=path.join(root,'profile');
const storeRoot=path.join(profile,'captures-v1');
const receipt=path.join(root,'native-will-quit.json');
const stamp1=path.join(root,'native-will-quit-first.json');
await assert.rejects(fs.lstat(profile),{code:'ENOENT'});
const marks=new Map<string,number>();
const start=()=>createProductNative({profile,gcMode:'normal',coldStart:true,
    workDeadlineMs:Number(process.hrtime.bigint()/1000000n)+180000,
    emit:async(stage)=>{marks.set(stage,(marks.get(stage)??0)+1);console.log('Candidate relaunch stage: '+stage);},
});
const owner=async(host:Awaited<ReturnType<typeof start>>)=>{
    const snapshot=await host.snapshot();
    assert.ok(snapshot.capture?.services.catalogOpen&&snapshot.capture.services.storeOpen);
    assert.ok(Object.values(snapshot.capture.owners).every(n=>n===0));
};
async function catalogFile(){
    assert.equal(await fs.realpath(storeRoot),storeRoot);
    const names=(await fs.readdir(storeRoot)).filter(n=>/^\.catalog-[a-f0-9-]{36}\.sqlite$/.test(n));
    assert.equal(names.length,1,'Exactly one physical disposable catalog expected');
    const file=path.join(storeRoot,names[0]);
    const st=await fs.lstat(file);
    assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1);
    return file;
}
async function evidence(ids:readonly string[]){
    const rows:Record<string,string>={};
    for(const id of ids){
        assert.match(id,/^[a-f0-9-]{36}$/);
        const dir=path.join(storeRoot,id);
        assert.equal(await fs.realpath(dir),dir);
        for(const entry of (await fs.readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
            assert.ok(entry.isFile()&&!entry.isSymbolicLink());
            const file=path.join(dir,entry.name), st=await fs.lstat(file);
            assert.ok(st.isFile()&&st.nlink===1);
            rows[id+'/'+entry.name]=createHash('sha256').update(await fs.readFile(file)).digest('hex');
        }
    }
    assert.ok(Object.keys(rows).length>=ids.length*2);
    return rows;
}
async function normalClose(host:Awaited<ReturnType<typeof start>>,failure?:unknown){
    try{await host.close();await host.assertExited();}
    catch(error){if(failure)throw new AggregateError([failure,error],'Relaunch case and shutdown failed.');throw error;}
    if(failure)throw failure;
}
let first=await start();
let before:Awaited<ReturnType<typeof first.page.evaluate>>|any, reads:any[], files:Record<string,string>, oldCatalog:string;
let exit1:unknown;
try{
    const page=first.page;
    await page.evaluate(()=>window.memoryProduct.coldBaselineBeforeFirstMount());
    await page.evaluate(()=>window.memoryProduct.mount());
    const run=await exerciseProductSerial(page,{ordinal:200001,payloadBytes:32768,viewer:false,awaitNativeRpcIdle:true});
    assert.ok(run.coverage.includes('run-success')&&run.coverage.includes('same-generation-rearm'));
    before=await page.evaluate(()=>window.memoryProduct.catalog());
    assert.equal(before.length,2);
    reads=await page.evaluate(async(ids:string[])=>Promise.all(ids.map(id=>window.memoryProduct.readSummary(id))),before.map((r:any)=>r.id));
    files=await evidence(before.map((r:any)=>r.id));
    oldCatalog=await catalogFile();
    await owner(first);
    await page.evaluate(()=>window.memoryProduct.joinAggregatePageOperations());
}catch(error){exit1=error;}
await normalClose(first,exit1);
await assert.rejects(fs.lstat(oldCatalog!),{code:'ENOENT'});
assert.deepEqual(await evidence(before.map((r:any)=>r.id)), files!);
const r1=await fs.lstat(receipt);
assert.ok(r1.isFile()&&!r1.isSymbolicLink()&&r1.nlink===1);
await assert.rejects(fs.lstat(stamp1),{code:'ENOENT'});
await fs.rename(receipt,stamp1);
await assert.rejects(fs.lstat(receipt),{code:'ENOENT'});
const second=await start();
let freshCatalog:string,exit2:unknown;
try{
    const page=second.page;
    await page.evaluate(()=>window.memoryProduct.coldBaselineBeforeFirstMount());
    const restored=await page.evaluate(()=>window.memoryProduct.catalog());
    assert.deepEqual(restored,before);
    const after=await page.evaluate(async(ids:string[])=>Promise.all(ids.map(id=>window.memoryProduct.readSummary(id))),before.map((r:any)=>r.id));
    assert.deepEqual(after,reads!);
    freshCatalog=await catalogFile();
    assert.notEqual(freshCatalog,oldCatalog!);
    assert.deepEqual(await evidence(before.map((r:any)=>r.id)),files!);
    await owner(second);
    await page.evaluate(()=>window.memoryProduct.closeRepository());
}catch(error){exit2=error;}
await normalClose(second,exit2);
await assert.rejects(fs.lstat(freshCatalog!),{code:'ENOENT'});
assert.deepEqual(await evidence(before.map((r:any)=>r.id)),files!);
assert.equal(marks.get('native-actual-exit'),2);
assert.equal(marks.get('native-will-quit'),2);
console.log('HUB_CANDIDATE_NATIVE_CATALOG_RELAUNCH_DIAGNOSTIC_PASSED');
