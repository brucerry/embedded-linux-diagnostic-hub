'use strict';
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const {attachHeldWriter}=require('./owned-results-export-gate.cjs');
const a=require('node:assert/strict'),test=require('node:test');
test('holds exactly one owned staging write, ignores neighbours, and joins real close', {timeout:5000},async t=>{
    const dir=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'hub-export-owned-'));
    const external=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'hub-export-neighbour-'));
    t.after(()=>{fs.rmSync(dir,{recursive:true,force:true});fs.rmSync(external,{recursive:true,force:true});});
    const basename='.diagnostic-hub-export-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.tmp';
    const original=fs.promises.open, owner=attachHeldWriter(fs,dir);
    try{
        const outside=await fs.promises.open(path.join(external,basename),'wx');
        await outside.write(Buffer.from('untouched'));await outside.close();
        a.deepEqual(owner.state(),{entered:false,released:false,joined:false,calls:0});
        const temp=path.join(dir,basename);
        const inside=await fs.promises.open(temp,'wx');
        const pending=inside.write(Buffer.from('held test data'));
        a.equal(owner.state().entered,true);
        a.equal(fs.lstatSync(temp).size,0);
        owner.unblock();await pending;await inside.close();
        a.deepEqual(owner.state(),{entered:true,released:true,joined:true,calls:1});
        a.equal(fs.readFileSync(temp,'utf8'),'held test data');
    }finally{owner.restore();}
    a.equal(fs.promises.open,original);
});
test('refuses other directory modes and symlinked roots',async t=>{
    const dir=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'hub-export-refuse-'));
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
    fs.mkdirSync(dir+'/public',{mode:0o755});
    fs.symlinkSync(dir+'/public',dir+'/alias');
    a.throws(()=>attachHeldWriter(fs,dir+'/public'));
    a.throws(()=>attachHeldWriter(fs,dir+'/alias'));
});
test('a genuine one-byte ENOSPC surfaces through only the owned write', {timeout:5000},async t=>{
    const dir=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'hub-enospc-owned-'));
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
    const owner=attachHeldWriter(fs,dir,{injectEnospc:true});
    const file=path.join(dir,'.diagnostic-hub-export-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.tmp');
    try{
        const h=await fs.promises.open(file,'wx');
        try{
            const p=h.write(Buffer.from('held synthetic write'));
            a.equal(owner.state().entered,true);a.equal(owner.failure(),null);
            owner.unblock();await a.rejects(p,{code:'ENOSPC'});
            a.equal(owner.failure(),'ENOSPC');
            a.equal(fs.statSync(file).size,0);
        }finally{await h.close();}
        a.equal(owner.state().joined,true);
    }finally{owner.restore();}
});
