import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {createPrivateFaultDestination} from './native-selected-route';
async function fixture(){
    const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'hub-fault-output-')));
    const session={owner:{},profile:{},frame:{}};
    let ownedReaders=0;
    const settled=()=>({...session,id:8,router:'idle',registry:'idle',ownedReaders,ownedWriters:0});
    const route=await createPrivateFaultDestination(root,session,()=>session,settled);
    const id=randomUUID();
    route.arm([id]);
    route.observeRequest({...session,id:8,format:'json',scope:{title:'Selected Serial captures',ids:[id]}});
    const file=await route.destination(session,8);
    await route.retire();
    return {root,route,file,setActive:()=>{ownedReaders=1}};
}
test('retired fault output is removed once, unrelated path stays',async()=>{
    const x=await fixture();
    try{
        await x.route.verifyRetiredSentinel();
        const other=path.join(x.root,'unrelated');await fs.writeFile(other,'keep');
        assert.equal((await x.route.removeRetiredSentinel()).removed,true);
        assert.deepEqual(await fs.readdir(x.root),['unrelated']);
        await assert.rejects(x.route.removeRetiredSentinel());
    }finally{await fs.rm(x.root,{recursive:true,force:true})}
});
test('unexpected directory entry blocks removal of fault sentinel',async()=>{
    const x=await fixture();
    try{
        await fs.writeFile(path.join(path.dirname(x.file),'foreign'),'keep');
        await assert.rejects(x.route.removeRetiredSentinel());
        assert.equal(await fs.readFile(x.file,'utf8'),'original fixture report');
    }finally{await fs.rm(x.root,{recursive:true,force:true})}
});

test('active reader blocks retirement cleanup',async()=>{
    const x=await fixture();
    try{
        x.setActive();
        await assert.rejects(x.route.removeRetiredSentinel());
        assert.equal(await fs.readFile(x.file,'utf8'),'original fixture report');
    }finally{await fs.rm(x.root,{recursive:true,force:true})}
});
