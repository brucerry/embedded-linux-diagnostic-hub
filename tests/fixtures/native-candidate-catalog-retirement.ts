import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {NativeCaptureStore} from '../../electron/capture-store';
import type {NativeCaptureHost} from '../../electron/capture-host';
import {observeCandidateNativeCapture} from './memory-product-candidate-capture';
import {witnessNativeCatalog} from './native-aggregate-catalog-witness';

type StoreState={catalog?:{db:{isOpen:boolean}};catalogFile?:string;closed:boolean;
    readers:Map<string,number>;pins:number;catalogCloseFailure?:unknown;catalogUnconfirmedFile?:unknown};
const nativeStore=(host:NativeCaptureHost)=>(host as unknown as {store:NativeCaptureStore}).store;
const state=(store:NativeCaptureStore)=>store as unknown as StoreState;
const busy=(error:unknown)=>(error as {code?:string})?.code==='busy';
/** Diagnostic only: replaces the actual main-owned SQLite host using the real shutdown/open paths.
 * Never a browser IndexedDB receipt. Private caller owns profile/window and blocks new IPC. */
export async function retireCandidateNativeCatalog(input:{
    profile:string;
    host:NativeCaptureHost;
    router:object;
    expectedIDs:readonly string[];
    check():void;
    reopen(old:NativeCaptureHost):Promise<NativeCaptureHost>;
}) {
    const {host,router,profile}=input,store=nativeStore(host),before=state(store);
    const idList=[...input.expectedIDs].sort();
    assert.ok(idList.length>0&&idList.length<=3 && new Set(idList).size===idList.length);
    const idle=(h:NativeCaptureHost)=>{
        input.check();
        const observed=observeCandidateNativeCapture(h,router);
        assert.ok(observed?.services.storeOpen);
        assert.ok(Object.values(observed.owners).every(n=>n===0));
    };
    idle(host);
    const oldCatalog=before.catalog,oldFile=before.catalogFile;
    assert.ok(oldCatalog?.db.isOpen&&oldFile);
    assert.equal(await fs.realpath(oldFile),oldFile);
    const captureRoot=await fs.realpath(path.join(profile,'captures-v1'));
    assert.equal(path.dirname(oldFile),captureRoot);
    const evidence=async()=>{
        const out:Record<string,string>={};
        for(const id of idList){
            assert.match(id,/^[a-f0-9-]{36}$/);
            const directory=path.join(captureRoot,id);
            assert.equal(await fs.realpath(directory),directory);
            for(const f of (await fs.readdir(directory)).sort()){
                const file=path.join(directory,f),info=await fs.lstat(file);
                assert.ok(info.isFile()&&!info.isSymbolicLink()&&info.nlink===1&&info.size<=16*1024*1024);
                out[id+'/'+f]=createHash('sha256').update(await fs.readFile(file)).digest('hex');
            }
        }
        return out;
    };
    const catalog=await witnessNativeCatalog(store);
    assert.equal(catalog.rows,idList.length);
    assert.deepEqual((await store.page()).records.map(r=>r.id).sort(),idList);
    const prior=await evidence(); idle(host);
    const pin=await store.pin(),iterator=store.read(idList[0]);
    try {
        assert.equal((await iterator.next()).done,false);
        assert.ok(before.readers.size>0&&before.pins===1);
        await assert.rejects(store.close(),busy);
        await assert.rejects(NativeCaptureStore.open(profile,{profileOwned:true}),busy);
        assert.equal(before.catalog,oldCatalog);
        assert.equal(oldCatalog.db.isOpen,true);
        assert.equal(before.closed,false);
    } finally {
        await iterator.return(undefined);
        await pin.release();
    }
    idle(host);
    assert.deepEqual(await evidence(),prior);
    await host.shutdown(); input.check();
    assert.equal(oldCatalog.db.isOpen,false);
    assert.equal(before.closed,true);
    assert.equal(before.catalog,undefined);
    assert.equal(before.catalogCloseFailure,undefined);
    assert.equal(before.catalogUnconfirmedFile,undefined);
    await assert.rejects(fs.lstat(oldFile),{code:'ENOENT'});
    await assert.rejects(store.page(),/closed/);
    const next=await input.reopen(host);
    assert.notEqual(next,host);
    const newStore=nativeStore(next),after=state(newStore);
    assert.ok(after.catalog?.db.isOpen&&after.catalogFile);
    assert.notEqual(after.catalogFile,oldFile);
    assert.equal(await fs.realpath(after.catalogFile),after.catalogFile);
    assert.deepEqual(await witnessNativeCatalog(newStore),catalog);
    assert.deepEqual(await evidence(),prior);
    idle(next);
    return Object.freeze({case:'sqlite-catalog-retirement-rebuild',backend:'native-sqlite',
        readersAndPinsRefused:true,oldDatabaseClosed:true,oldCatalogAbsent:true,
        replacementCatalogOpen:true,catalogSHA256:catalog.sha256,captureCount:idList.length,
        artifactsUnchanged:true,qualified:false as const});
}
