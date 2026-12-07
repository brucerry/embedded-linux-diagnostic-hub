'use strict';
const a=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {once}=require('node:events');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const {birth,fellWithin,observe}=require('./linux-save-lifetime.cjs');
const digest=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');
test('observes two real execs and refuses stale profile, false mount retirement or changed image',async()=>{
    const d=fs.mkdtempSync(path.join(os.tmpdir(),'hub-owned-save-witness-'));
    const mount=path.join(d,'.mount_sample'),profile=path.join(d,'profile'),image=path.join(d,'image');
    fs.mkdirSync(path.join(mount,'resources'),{recursive:true});fs.mkdirSync(profile,{mode:0o700});
    fs.writeFileSync(image,'fixture image');fs.writeFileSync(path.join(mount,'resources','app.asar'),'fixture archive');
    const exe=path.join(mount,'child');fs.copyFileSync('/usr/bin/sleep',exe);fs.chmodSync(exe,0o700);
    const children=Array.from({length:2},()=>spawn(exe,['0.4']));
    const waits=children.map(child=>once(child,'exit'));
    try{
        const args={image,imageHash:digest(image),asar:digest(path.join(mount,'resources','app.asar')),
            mount,profile,main:children[0].pid,renderer:children[1].pid,digest};
        await Promise.all(children.map(child=>once(child,'spawn')));
        const join=observe(args);
        join.beforeClose();
        a.throws(()=>observe({...args,renderer:args.main}),/different|strictly unequal|Expected/);
        fs.renameSync(profile,profile+'-prior');fs.mkdirSync(profile,{mode:0o700});
        a.throws(()=>join.beforeClose());
        fs.rmdirSync(profile);fs.renameSync(profile+'-prior',profile);
        a.ok(birth(args.main));a.ok(birth(args.renderer));
        a.deepEqual(await Promise.all(waits),[[0,null],[0,null]]);
        await a.rejects(join.afterClose(()=> 'fuse'));
        const r=await join.afterClose(()=> '');
        a.equal(r.mainRendererRetired,true);a.equal(r.externalObserverRequired,true);a.equal(r.releaseAcceptance,false);
        fs.appendFileSync(image,'different');
        await a.rejects(join.afterClose(()=> ''));
        a.throws(()=>observe(args));
        a.equal(fellWithin(mount+'/child',mount),true);
        a.equal(fellWithin(mount+'-alias/child',mount),false);
    }finally{
        for(const child of children)if(child.exitCode===null&&child.signalCode===null)child.kill();
        await Promise.allSettled(waits);
        fs.rmSync(d,{recursive:true,force:true});
    }
});
