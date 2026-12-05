'use strict';
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict'),test=require('node:test');
const h=require('./index-reopen.cjs'), id='owned-capture', image='a'.repeat(64);
const closure={noOwnedChildren:true,driverExit:0};
const privateDir=d=>fs.mkdirSync(d,{mode:0o700});
function create(t){
    const base=fs.mkdtempSync(path.join(__dirname,'proof-'));
    const work=path.join(base,'work'),profile=path.join(work,'profile'),root=path.join(profile,'captures-v1'),dir=path.join(root,id);
    for(const x of [work,profile,root,dir])privateDir(x);
    t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
    const raw=path.join(dir,'raw.jsonl');
    fs.writeFileSync(raw,'fixture body',{mode:0o600});
    fs.writeFileSync(path.join(dir,'metadata.json'),'fixture metadata',{mode:0o600});
    const receipt={artifactSHA256:image,phase:'seed',normalExit:true,mountReleased:true,
        chromiumSandboxEnabled:true,id,evidence:h.snapshot(work,id),profileInode:h.ownedDirectory(profile)};
    return {work,root,raw,receipt,stale:path.join(root,h.staleName)};
}
test('old index custody, fresh index admission and post-close byte integrity',t=>{
    const x=create(t), p=h.seed(x.work,x.receipt,closure,image);
    h.preOpen(x.work,p,image);
    a.throws(()=>h.verifyOpen(x.work,p,[id]));
    fs.unlinkSync(x.stale);
    const fresh=path.join(x.root,'.catalog-def00000-0000-4000-8000-000000000000.sqlite');
    fs.writeFileSync(fresh,'fresh',{mode:0o600});
    a.throws(()=>h.verifyOpen(x.work,p,['injected']));
    h.verifyOpen(x.work,p,[id]);
    a.throws(()=>h.verifyClosed(x.work,p));
    fs.unlinkSync(fresh);h.verifyClosed(x.work,p);
});
test('refuses failed closure and wrong package without creating any index',t=>{
    const x=create(t);
    a.throws(()=>h.seed(x.work,x.receipt,{...closure,noOwnedChildren:false},image));
    a.throws(()=>h.seed(x.work,x.receipt,closure,'b'.repeat(64)));
    a.deepEqual(h.indexes(x.work),[]);
});
test('refuses replaced journal, symlink, and changed stale bytes',t=>{
    const x=create(t),p=h.seed(x.work,x.receipt,closure,image);
    fs.writeFileSync(x.stale,'replaced');
    a.throws(()=>h.preOpen(x.work,p,image));
    fs.writeFileSync(x.raw,'changed');
    a.throws(()=>h.verifyClosed(x.work,p));
    fs.unlinkSync(x.raw);fs.symlinkSync(x.stale,x.raw);
    a.throws(()=>h.snapshot(x.work,id));
});
test('second stale comparison requires a completed previous reopen and fresh marker',t=>{
    const x=create(t),p=h.seed(x.work,x.receipt,closure,image);
    const r={phase:'reopen',ordinal:1,artifactSHA256:image,profileInode:p.profileInode,bytesRead:1024*1024,
        normalExit:true,mountReleased:true,chromiumSandboxEnabled:true,newIndexRemovedOnClose:true,
        staleRemoved:true,oneNewIndex:true,contentUnchanged:true,profileReused:true};
    a.throws(()=>h.reseed(x.work,p,r,closure,image));
    fs.unlinkSync(x.stale);
    a.throws(()=>h.reseed(x.work,p,r,{...closure,noOwnedChildren:false},image));
    const q=h.reseed(x.work,p,r,closure,image);
    a.equal(q.ordinal,2);
    a.notEqual(q.staleSHA256,p.staleSHA256);
    h.preOpen(x.work,q,image);
});
