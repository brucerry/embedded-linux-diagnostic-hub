import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { projectOwnedReview, recheckOwnedReview, projectPreparedOwnedCandidate, OwnedJournalProjection } from './windows-registration-owned-lifecycle-source-dormant.ts';

const sha = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
const product='dev.diagnostichub.desktop', root='C:\\Users\\Fixture\\Hub';
const id='11111111-1111-4111-8111-111111111111', oldTxn='22222222-2222-4222-8222-222222222222',
    newTxn='33333333-3333-4333-8333-333333333333', priorOp='44444444-4444-4444-8444-444444444444';
const choices={startMenu:true,desktop:false,launch:false};
function packageFixture(version:string,commit:string) {
    const source={schemaVersion:1,product,layout:'windows-nsis',platform:'win32',arch:'x64',
        version,sourceCommit:commit,entryPoint:'Diagnostic Hub.exe',
        files:[{kind:'file',path:'Diagnostic Hub.exe',bytes:42,sha256:'a'.repeat(64)}]};
    const descriptor=Buffer.from(JSON.stringify(source,null,2));
    const manifest={...source,files:[...source.files,
        {kind:'file',path:'diagnostic-hub-setup-payload.json',bytes:descriptor.byteLength,sha256:sha(descriptor)},
        {kind:'file',path:'Uninstall Diagnostic Hub.exe',bytes:43,sha256:'b'.repeat(64)}]};
    const manifestRaw=JSON.stringify(manifest),digest=sha(manifestRaw);
    const record={schemaVersion:1,product,installationId:id,manifestSHA256:digest,profile:'dedicated'};
    return {source,descriptor,manifest,manifestRaw,digest,record,recordRaw:Buffer.from(JSON.stringify(record))};
}
function fixture(action:'update'|'repair'='update'){
    const old=action==='update'?packageFixture('0.6.0-v2','c'.repeat(40)):packageFixture('0.6.0','d'.repeat(40));
    const next=action==='update'?packageFixture('0.6.0','d'.repeat(40)):old;
    const owner={transactionId:oldTxn,schemaVersion:1,product,installationId:id,root,options:choices,
        integrations:[{kind:'registry',path:'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DiagnosticHub-'+id,
            values:{InstallLocation:root,DisplayVersion:old.source.version}}]};
    const actualOld={record:old.record,manifest:old.manifest,owner,digest:old.digest};
    const bytes={manifest:Buffer.from(old.manifestRaw),record:old.recordRaw,owner:Buffer.from(JSON.stringify(owner,null,2)),
        descriptor:old.descriptor,validatedDescriptor:old.source};
    const candidateSHA256=sha(JSON.stringify(next.source));
    const raw=JSON.stringify({root,digest:old.digest,id,candidate:candidateSHA256,journal:null});
    const probe={root,state:'owned',installedVersion:old.source.version,candidateVersion:next.source.version,
        actions:['launch',action],reviewToken:sha(raw),needsRepair:false};
    const prior={root,installationId:id,generation:1,operation:priorOp,receipt:'e'.repeat(64),headSHA256:'f'.repeat(64),
        scopeSHA256:'1'.repeat(64),ownerSHA256:sha(bytes.owner),manifestSHA256:old.digest};
    const newOwner={transactionId:newTxn,schemaVersion:1,product,installationId:id,root,options:choices,integrations:[]};
    const newOwnerRaw=Buffer.from(JSON.stringify(newOwner));
    const getReview=()=>projectOwnedReview(probe,raw,probe.reviewToken,action,true,actualOld,bytes,next.source,choices,prior);
    const ready=()=>{const v=getReview();recheckOwnedReview(v,{...probe},raw,actualOld,bytes,next.source,prior);return v;};
    const getPrepared=()=>projectPreparedOwnedCandidate(ready(),next.source,next.descriptor,next.source,next.manifest,
        next.manifestRaw,next.record,next.recordRaw,newOwner,newOwnerRaw,newTxn);
    const journal=(phase:string)=>({schemaVersion:1,product,transactionId:newTxn,installationId:id,root,
        candidateDigest:next.digest,candidateVersion:next.source.version,oldDigest:old.digest,phase,
        ...(phase==='candidate-active'?{candidateActivatedAt:1710000000000}:{})});
    return {old,next,actualOld,bytes,raw,probe,prior,newOwner,newOwnerRaw,getReview,ready,getPrepared,journal};
}
test('genuine distinct old/new expected metadata and monotone original raw phase sequence',()=>{
    const f=fixture(),p=f.getPrepared();
    assert.equal(p.review.old.installedManifestSHA256,f.old.digest);
    assert.equal(p.candidate.installedManifestSHA256,f.next.digest);
    assert.notEqual(f.old.digest,f.next.digest);assert.equal(p.review.oldTransactionId,oldTxn);
    assert.equal(p.transactionId,newTxn);assert.equal(p.review.oldOwnerSHA256,sha(f.bytes.owner));
    assert.equal(p.review.old.sourceDescriptorBytes,f.old.descriptor.byteLength);
    assert.equal(p.candidate.sourceDescriptorSHA256,sha(f.next.descriptor));
    assert.ok(Object.isFrozen(p)&&Object.isFrozen(p.review)&&Object.isFrozen(p.review.prior));
    const j=new OwnedJournalProjection(p);
    for(const phase of ['copying','prepared','old-retained','candidate-active']){
        const actual=f.journal(phase),raw=JSON.stringify(actual,null,2),v=j.observe(actual,raw);
        assert.equal(v.phase,phase);assert.equal(v.rawSHA256,sha(raw));assert.equal(v.raw,raw);
        assert.equal(v.activatedAt,phase==='candidate-active'?1710000000000:null);
    }
    const active=f.journal('candidate-active');assert.throws(()=>j.observe(active,JSON.stringify(active,null,2)));
});
test('same-digest repair still carries distinct original owner/transaction and actual raw journal',()=>{
    const f=fixture('repair'),p=f.getPrepared();
    assert.equal(p.candidate.installedManifestSHA256,p.review.old.installedManifestSHA256);
    assert.notEqual(p.transactionId,p.review.oldTransactionId);assert.equal(p.review.action,'repair');
    const j=new OwnedJournalProjection(p),v=f.journal('copying');
    assert.equal(j.observe(v,JSON.stringify(v,null,2)).phase,'copying');
    assert.throws(()=>new OwnedJournalProjection(p));
    const next=f.journal('prepared');assert.throws(()=>j.observe(next,JSON.stringify(next,null,2)));
    assert.throws(()=>new OwnedJournalProjection({...p}));
    assert.throws(()=>projectPreparedOwnedCandidate(f.ready(),f.next.source,f.next.descriptor,f.next.source,f.next.manifest,
        f.next.manifestRaw,f.next.record,f.next.recordRaw,{...f.newOwner,transactionId:oldTxn},
        Buffer.from(JSON.stringify({...f.newOwner,transactionId:oldTxn})),oldTxn));
});
test('no legacy genesis, portable layout, wrong owner/prior, unresolved journal or action drift',()=>{
    const f=fixture();
    const review=(old=f.actualOld,bytes=f.bytes,prior=f.prior,probe=f.probe,raw=f.raw)=>
        projectOwnedReview(probe,raw,probe.reviewToken,'update',true,old,bytes,f.next.source,choices,prior);
    assert.throws(()=>review(f.actualOld,f.bytes,{...f.prior,generation:0}));
    assert.throws(()=>review(f.actualOld,f.bytes,null as unknown as typeof f.prior));
    assert.throws(()=>review({...f.actualOld,record:{...f.old.record,profile:'existing-mac'}},f.bytes));
    assert.throws(()=>review(f.actualOld,f.bytes,{...f.prior,ownerSHA256:'0'.repeat(64)}));
    assert.throws(()=>review(f.actualOld,f.bytes,{...f.prior,manifestSHA256:f.next.digest}));
    assert.throws(()=>review(f.actualOld,f.bytes,{...f.prior,root:'C:\\Other'}));
    assert.throws(()=>review({...f.actualOld,manifest:{...f.old.manifest,layout:'windows-folder'}},f.bytes));
    assert.throws(()=>review(f.actualOld,{...f.bytes,descriptor:Buffer.from('changed')}));
    assert.throws(()=>review(f.actualOld,f.bytes,f.prior,{...f.probe,actions:['launch','repair']}));
    assert.throws(()=>review(f.actualOld,f.bytes,f.prior,{...f.probe,root:'C:\\'}));
    const raw=JSON.stringify({...JSON.parse(f.raw),journal:{phase:'candidate-active'}});
    assert.throws(()=>review(f.actualOld,f.bytes,f.prior,{...f.probe,reviewToken:sha(raw)},raw));
    assert.throws(()=>projectOwnedReview(f.probe,f.raw,f.probe.reviewToken,'update',false,f.actualOld,f.bytes,f.next.source,choices,f.prior));
});
test('actual re-projection compares old raw/owner/prior and current original token',()=>{
    const f=fixture(),before=f.getReview();
    recheckOwnedReview(before,{...f.probe},f.raw,f.actualOld,f.bytes,f.next.source,f.prior);
    assert.throws(()=>recheckOwnedReview(f.getReview(),{...f.probe},f.raw,f.actualOld,f.bytes,f.next.source,{...f.prior,receipt:'2'.repeat(64)}));
    assert.throws(()=>recheckOwnedReview(f.getReview(),{...f.probe},f.raw,f.actualOld,f.bytes,{...f.next.source,sourceCommit:'e'.repeat(40)},f.prior));
    assert.throws(()=>recheckOwnedReview(f.getReview(),{...f.probe},f.raw,f.actualOld,{...f.bytes,owner:Buffer.from('{}')},f.next.source,f.prior));
    assert.throws(()=>recheckOwnedReview(f.getReview(),f.probe,f.raw,f.actualOld,f.bytes,f.next.source,f.prior));
    assert.throws(()=>recheckOwnedReview(before,{...f.probe},f.raw,f.actualOld,f.bytes,f.next.source,f.prior));
    assert.throws(()=>projectPreparedOwnedCandidate(before,f.next.source,f.next.descriptor,f.next.source,f.next.manifest,
        f.next.manifestRaw,f.next.record,f.next.recordRaw,f.newOwner,f.newOwnerRaw,newTxn));
    const valid=f.ready();assert.throws(()=>projectPreparedOwnedCandidate({...valid},f.next.source,f.next.descriptor,f.next.source,f.next.manifest,
        f.next.manifestRaw,f.next.record,f.next.recordRaw,f.newOwner,f.newOwnerRaw,newTxn));
});
test('raw journal wrong old digest/order/extra/activation refuses permanently',()=>{
    const f=fixture();
    for(const bad of [
        f.journal('prepared'),{...f.journal('copying'),oldDigest:null},
        {...f.journal('copying'),operation:'remove'},{...f.journal('copying'),candidateActivatedAt:1},
        {...f.journal('copying'),transactionId:oldTxn},
    ]){
        const j=new OwnedJournalProjection(f.getPrepared());
        assert.throws(()=>j.observe(bad,JSON.stringify(bad,null,2)));
        const good=f.journal('copying');assert.throws(()=>j.observe(good,JSON.stringify(good,null,2)));
    }
    const j=new OwnedJournalProjection(f.getPrepared());
    for(const phase of ['copying','prepared','old-retained']){const a=f.journal(phase);j.observe(a,JSON.stringify(a,null,2));}
    const bad={...f.journal('candidate-active'),candidateActivatedAt:0};
    assert.throws(()=>j.observe(bad,JSON.stringify(bad,null,2)));
});
test('caught nested or pre-ready expected-review refusal stays poisoned through prepare and journal',()=>{
    const f=fixture();
    const prepare=(r: ReturnType<typeof f.getReview>, candidate=f.next.source)=>
        projectPreparedOwnedCandidate(r,candidate,f.next.descriptor,f.next.source,f.next.manifest,
            f.next.manifestRaw,f.next.record,f.next.recordRaw,f.newOwner,f.newOwnerRaw,newTxn);
    const early=f.getReview();
    assert.throws(()=>prepare(early));
    assert.throws(()=>recheckOwnedReview(early,{...f.probe},f.raw,f.actualOld,f.bytes,f.next.source,f.prior));
    assert.throws(()=>prepare(early));

    const nested=f.ready();let entered=0;
    const withNested={...f.next.source,toJSON(){
        entered++;assert.throws(()=>prepare(nested));return f.next.source;
    }};
    assert.throws(()=>prepare(nested,withNested));
    assert.equal(entered,1);assert.throws(()=>prepare(nested));

    const rechecked=f.ready();entered=0;
    const withRecheck={...f.next.source,toJSON(){
        entered++;assert.throws(()=>recheckOwnedReview(rechecked,{...f.probe},f.raw,f.actualOld,f.bytes,f.next.source,f.prior));return f.next.source;
    }};
    assert.throws(()=>prepare(rechecked,withRecheck));assert.equal(entered,1);

    const later=f.ready(),p=prepare(later),j=new OwnedJournalProjection(p),copy=f.journal('copying');
    assert.equal(j.observe(copy,JSON.stringify(copy,null,2)).phase,'copying');
    assert.throws(()=>prepare(later));const next=f.journal('prepared');
    assert.throws(()=>j.observe(next,JSON.stringify(next,null,2)));

    const beforeConstruct=f.ready(),pending=prepare(beforeConstruct);
    assert.throws(()=>prepare(beforeConstruct));assert.throws(()=>new OwnedJournalProjection(pending));

    const during=f.ready(),duringPrepared=prepare(during),duringJournal=new OwnedJournalProjection(duringPrepared);
    const actual=f.journal('copying');let callbackSeen=0;
    const raw=JSON.stringify(actual,null,2);
    const withTrap=new Proxy(actual,{getOwnPropertyDescriptor(target,key){
        callbackSeen++;assert.throws(()=>prepare(during));return Reflect.getOwnPropertyDescriptor(target,key);
    }});
    assert.throws(()=>duringJournal.observe(withTrap,raw));
    assert.ok(callbackSeen>0);assert.throws(()=>duringJournal.observe(actual,raw));
});
test('active activation and all original journal fields are captured as exact own data',()=>{
    const f=fixture();
    function readyJournal(){
        const j=new OwnedJournalProjection(f.getPrepared());
        for(const phase of ['copying','prepared','old-retained']){const v=f.journal(phase);j.observe(v,JSON.stringify(v,null,2));}
        return j;
    }
    const actual=f.journal('candidate-active'),raw=JSON.stringify(actual,null,2),normal=readyJournal();
    const result=normal.observe(actual,raw);
    assert.equal(result.activatedAt,JSON.parse(result.raw).candidateActivatedAt);
    assert.equal(result.rawSHA256,sha(result.raw));
    const active=readyJournal();let reads=0;
    const dynamic={...actual,get candidateActivatedAt(){
        reads++;return reads<6?1710000000000:1710000000001;
    }};
    assert.throws(()=>active.observe(dynamic,raw));assert.equal(reads,0);
    assert.throws(()=>active.observe(actual,raw));
    const first=new OwnedJournalProjection(f.getPrepared()),copy=f.journal('copying');
    let rootReads=0;
    const withRoot={...copy,get root(){rootReads++;return root;}};
    assert.throws(()=>first.observe(withRoot,JSON.stringify(copy,null,2)));assert.equal(rootReads,0);
});
test('descriptor/candidate outward scalars use verified raw snapshot; prior/probe accessors refuse',()=>{
    const f=fixture();let reads=0;
    const dynamicSource={...f.old.source,get version(){reads++;return reads===1?f.old.source.version:'9.0.0';}};
    const projected=projectOwnedReview(f.probe,f.raw,f.probe.reviewToken,'update',true,f.actualOld,
        {...f.bytes,validatedDescriptor:dynamicSource},f.next.source,choices,f.prior);
    assert.equal(projected.old.version,f.old.source.version);assert.equal(reads,1);
    reads=0;
    const dynamicCandidate={...f.next.source,get version(){reads++;return reads===1?f.next.source.version:'9.0.0';}};
    const next=projectOwnedReview(f.probe,f.raw,f.probe.reviewToken,'update',true,f.actualOld,
        f.bytes,dynamicCandidate,choices,f.prior);
    assert.equal(next.candidateVersion,f.next.source.version);assert.equal(reads,1);
    reads=0;
    const prior={...f.prior,get generation(){reads++;return 1;}};
    assert.throws(()=>projectOwnedReview(f.probe,f.raw,f.probe.reviewToken,'update',true,f.actualOld,
        f.bytes,f.next.source,choices,prior));assert.equal(reads,0);
    reads=0;
    const probe={...f.probe,get root(){reads++;return root;}};
    assert.throws(()=>projectOwnedReview(probe,f.raw,f.probe.reviewToken,'update',true,f.actualOld,
        f.bytes,f.next.source,choices,f.prior));assert.equal(reads,0);
});
