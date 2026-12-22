import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { NativeCaptureStore } from '../electron/capture-store';
import { CaptureWriter } from '../shared/capture-writer';

const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
type CatalogInternals={catalog?:{db:{isOpen:boolean}};catalogFile?:string;closed:boolean;
    readers:Map<string,number>;pins:number;catalogCloseFailure?:unknown;catalogUnconfirmedFile?:unknown};
const probe=(store:NativeCaptureStore)=>store as unknown as CatalogInternals;
const isBusy=(error:any)=>error?.code==='busy';
async function readBack(store:NativeCaptureStore,id:string){
    const payload:Buffer[]=[];
    for await(const event of store.read(id))
        if(event.type==='frame')payload.push(Buffer.from(event.frame.bytes));
    return sha(Buffer.concat(payload));
}

test('native SQLite catalog replacement refuses pending custody, retires old connection and rebuilds from exact evidence',async()=>{
    const root=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'hub-catalog-lifecycle-'));
    const first=await NativeCaptureStore.open(root,{profileOwned:true});
    let next:NativeCaptureStore|undefined;
    let pin:Awaited<ReturnType<NativeCaptureStore['pin']>>|undefined;
    let iterator:ReturnType<NativeCaptureStore['read']>|undefined;
    try {
        const stamp='2026-12-22T00:00:00.000Z';
        const ids:string[]=[],digests:string[]=[];
        for(let i=0;i<2;i++){
            const bytes=Buffer.from('candidate native evidence '+i);
            const writer=await CaptureWriter.begin(first,{transport:'serial',receiveTimeSource:'local-client',
                runId:'catalog-fixture-'+i,stepId:'step',name:'Catalog fixture',command:'capture-'+i,startedAt:stamp});
            await writer.append(bytes,stamp,'serial');
            ids.push((await writer.finish('prompt-observed')).id);
            digests.push(sha(bytes));
        }
        const before=await first.page();
        const owner=probe(first),old=owner.catalog,oldFile=owner.catalogFile;
        assert.ok(old&&oldFile&&old.db.isOpen);
        assert.equal(await fs.realpath(oldFile),oldFile);
        const evidenceFiles=async()=>{
            const records:Record<string,string>={};
            for(const id of ids){
                const folder=path.join(root,'captures-v1',id);
                for(const entry of await fs.readdir(folder,{withFileTypes:true})){
                    assert.ok(entry.isFile()&&!entry.isSymbolicLink());
                    records[id+'/'+entry.name]=sha(await fs.readFile(path.join(folder,entry.name)));
                }
            }
            return records;
        };
        const evidence=await evidenceFiles();
        pin=await first.pin();
        iterator=first.read(ids[0]);
        const entered=await iterator.next();
        assert.equal(entered.done,false);
        assert.equal(owner.pins,1);
        assert.ok(owner.readers.size>0);
        await assert.rejects(first.close(),isBusy);
        await assert.rejects(NativeCaptureStore.open(root,{profileOwned:true}),isBusy);
        assert.equal(owner.catalog,old);
        assert.equal(old.db.isOpen,true);
        assert.equal(owner.closed,false);
        assert.deepEqual(await evidenceFiles(),evidence);
        await iterator.return(undefined);iterator=undefined;
        assert.equal(owner.readers.size,0);
        await assert.rejects(first.close(),isBusy);
        await pin.release();pin=undefined;
        assert.equal(owner.pins,0);
        await first.close();
        assert.equal(old.db.isOpen,false);
        assert.equal(owner.closed,true);
        assert.equal(owner.catalog,undefined);
        assert.equal(owner.catalogCloseFailure,undefined);
        assert.equal(owner.catalogUnconfirmedFile,undefined);
        await assert.rejects(fs.lstat(oldFile),{code:'ENOENT'});
        await assert.rejects(first.page(),/closed/);
        next=await NativeCaptureStore.open(root,{profileOwned:true});
        const rebuilt=probe(next);
        assert.ok(rebuilt.catalog?.db.isOpen&&rebuilt.catalogFile);
        assert.notEqual(rebuilt.catalogFile,oldFile);
        assert.deepEqual(await next.page(),before);
        assert.deepEqual(await Promise.all(ids.map(id=>readBack(next!,id))),digests);
        assert.deepEqual(await evidenceFiles(),evidence);
        assert.equal(next.recoveryFailure,undefined);
        const newDb=rebuilt.catalog.db;
        await next.close();
        assert.equal(newDb.isOpen,false);
        assert.equal(rebuilt.pins,0);
        assert.equal(rebuilt.readers.size,0);
    } finally{
        await iterator?.return(undefined);
        await pin?.release();
        await next?.close();
        await first.close();
        await fs.rm(root,{recursive:true});
    }
});
