import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { OriginalRemovalProjection, OriginalInverseProjection } from './windows-registration-remove-inverse-source-dormant.ts';

const sha=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
const product='dev.diagnostichub.desktop',root='C:\\Users\\Fixture\\Hub',
    id='11111111-1111-4111-8111-111111111111',oldTxn='22222222-2222-4222-8222-222222222222',
    forwardTxn='33333333-3333-4333-8333-333333333333',oldOp='44444444-4444-4444-8444-444444444444',
    forwardOp='55555555-5555-4555-8555-555555555555',removeTxn='66666666-6666-4666-8666-666666666666';
const options={startMenu:true,desktop:false,launch:false};
function fixture(version:string,commit:string,tx:string,ownerSaved=true){
    const source={schemaVersion:1,product,layout:'windows-nsis',platform:'win32',arch:'x64',version,sourceCommit:commit,
        entryPoint:'Diagnostic Hub.exe',files:[{kind:'file',path:'Diagnostic Hub.exe',bytes:42,sha256:'a'.repeat(64)}]};
    const descriptor=Buffer.from(JSON.stringify(source,null,2));
    const manifest={...source,files:[...source.files,
        {kind:'file',path:'diagnostic-hub-setup-payload.json',bytes:descriptor.byteLength,sha256:sha(descriptor)},
        {kind:'file',path:'Uninstall Diagnostic Hub.exe',bytes:43,sha256:'b'.repeat(64)}]};
    const manifestRaw=Buffer.from(JSON.stringify(manifest)),digest=sha(manifestRaw);
    const record={schemaVersion:1,product,installationId:id,manifestSHA256:digest,profile:'dedicated'};
    const owner={transactionId:tx,schemaVersion:1,product,installationId:id,root,options,
        integrations:ownerSaved?[{kind:'registry',path:'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DiagnosticHub-'+id,
            values:{InstallLocation:root,DisplayVersion:version}}]:[]};
    const ownerRaw=Buffer.from(ownerSaved?JSON.stringify(owner,null,2):JSON.stringify(owner));
    const actual={record,manifest,owner,digest};
    const input={actual,manifest:manifestRaw,record:Buffer.from(JSON.stringify(record)),owner:ownerRaw,descriptor,validatedDescriptor:source};
    return {source,manifest,record,owner,actual,input,digest};
}
function prior(old:ReturnType<typeof fixture>){
    return {root,installationId:id,generation:1,operation:oldOp,receipt:'c'.repeat(64),headSHA256:'d'.repeat(64),
        scopeSHA256:'e'.repeat(64),ownerSHA256:sha(old.input.owner),manifestSHA256:old.digest};
}
function removal(){
    const old=fixture('0.6.0-v2','1'.repeat(40),oldTxn),other=fixture('0.6.0','2'.repeat(40),forwardTxn);
    const actualValidatedCandidate=other.source;
    const originalReviewRaw=JSON.stringify({root,digest:old.digest,id,candidate:sha(JSON.stringify(actualValidatedCandidate)),journal:null});
    const probe={root,state:'owned',installedVersion:old.source.version,candidateVersion:other.source.version,reviewToken:sha(originalReviewRaw)};
    const first={probe,originalReviewRaw,reviewToken:probe.reviewToken,consent:true,actualValidatedCandidate,current:old.input,nativePriorExpected:prior(old)};
    const again={...first,probe:{...probe},current:{...old.input,actual:{...old.actual}}};
    const snapshotRaw=Buffer.from(JSON.stringify(old.actual));
    const journal={schemaVersion:1,product,transactionId:removeTxn,installationId:id,root,candidateDigest:old.digest,
        candidateVersion:old.source.version,oldDigest:old.digest,operation:'remove',removalSnapshotSHA256:sha(snapshotRaw),phase:'remove-prepared'};
    return {old,other,first,again,snapshotRaw,journal,raw:JSON.stringify(journal,null,2)};
}
function inverse(mode:'update'|'repair'|'fresh'='update'){
    const old=mode==='fresh'?null:fixture(mode==='repair'?'0.6.0':'0.6.0-v2',(mode==='repair'?'2':'1').repeat(40),oldTxn);
    const staged=fixture('0.6.0','2'.repeat(40),forwardTxn,mode!=='fresh');
    const forwardJournal={schemaVersion:1,product,transactionId:forwardTxn,installationId:id,root,candidateDigest:staged.digest,
        candidateVersion:staged.source.version,oldDigest:old?.digest??null,phase:'candidate-active',candidateActivatedAt:1710000000000};
    const forwardJournalRaw=JSON.stringify(forwardJournal,null,2);
    const nativeForwardExpected={root,installationId:id,transactionId:forwardTxn,generation:old?2:1,operation:forwardOp,
        receipt:'f'.repeat(64),headSHA256:'3'.repeat(64),scopeSHA256:'e'.repeat(64),
        candidateManifestSHA256:staged.digest,candidateOwnerSHA256:sha(staged.input.owner),
        originalJournalSHA256:sha(forwardJournalRaw),prior:old?prior(old):null};
    const cleanupLedger={schemaVersion:1,product,transactionId:forwardTxn,installationId:id,root,mode:'rollback',slot:'stage',owned:staged.actual};
    const cleanupRaw=Buffer.from(JSON.stringify(cleanupLedger,null,2));
    const rollingBackJournal={...forwardJournal,phase:'rolling-back',cleanupSHA256:sha(cleanupRaw)};
    const rollingBackRaw=JSON.stringify(rollingBackJournal,null,2);
    return {old,staged,input:{forwardJournal,forwardJournalRaw,nativeForwardExpected,stagedCandidate:staged.input,
        restoredOld:old?.input??null,cleanupRaw,cleanupLedger,rollingBackJournal,rollingBackRaw}};
}
test('actual expected removed old metadata, distinct current package and original compact snapshot/remove-prepared raw',()=>{
    const f=removal(),p=new OriginalRemovalProjection();
    const v=p.project(f.first,f.again,removeTxn,f.snapshotRaw,f.journal,f.raw);
    assert.equal(v.review.current.version,f.old.source.version);
    assert.notEqual(v.review.current.manifestSHA256,f.other.digest);
    assert.equal(v.review.current.sourceDescriptorSHA256,sha(f.old.input.descriptor));
    assert.equal(v.review.current.ownerSHA256,sha(f.old.input.owner));
    assert.equal(v.snapshotRaw,f.snapshotRaw.toString('utf8'));assert.equal(v.snapshotSHA256,sha(f.snapshotRaw));
    assert.equal(v.journalRaw,f.raw);assert.equal(v.journalSHA256,sha(f.raw));
    assert.equal(JSON.parse(v.journalRaw).oldDigest,JSON.parse(v.journalRaw).candidateDigest);
    assert.equal(Object.hasOwn(JSON.parse(v.journalRaw),'candidateActivatedAt'),false);
    assert.ok(Object.isFrozen(v)&&Object.isFrozen(v.review)&&Object.isFrozen(v.review.current));
    assert.throws(()=>p.project(f.first,f.again,removeTxn,f.snapshotRaw,f.journal,f.raw));
});
test('removal no genesis/preview/portable/pending raw or mismatched current/pre-post review, no retry',()=>{
    const f=removal();
    const bads=[
        {...f.again,nativePriorExpected:{...f.again.nativePriorExpected,generation:0}},
        {...f.again,nativePriorExpected:null as unknown as typeof f.again.nativePriorExpected},
        {...f.again,nativePriorExpected:{...f.again.nativePriorExpected,ownerSHA256:'0'.repeat(64)}},
        {...f.again,current:{...f.again.current,descriptor:Buffer.from('changed')}},
        {...f.again,current:{...f.again.current,actual:{...f.old.actual,record:{...f.old.record,profile:'existing-mac'}}}},
        {...f.again,originalReviewRaw:JSON.stringify({...JSON.parse(f.again.originalReviewRaw),journal:{phase:'candidate-active'}})},
        {...f.again,reviewToken:'0'.repeat(64)},
        {...f.again,current:f.first.current},f.first,
    ];
    for(const again of bads){
        const p=new OriginalRemovalProjection();
        assert.throws(()=>p.project(f.first,again,removeTxn,f.snapshotRaw,f.journal,f.raw));
        assert.throws(()=>p.project(f.first,f.again,removeTxn,f.snapshotRaw,f.journal,f.raw));
    }
    assert.throws(()=>new OriginalRemovalProjection().project(f.first,f.again,removeTxn,Buffer.from('changed'),f.journal,f.raw));
    for(const j of [{...f.journal,candidateActivatedAt:1},{...f.journal,oldDigest:f.other.digest},{...f.journal,phase:'remove-payload'}])
        assert.throws(()=>new OriginalRemovalProjection().project(f.first,f.again,removeTxn,f.snapshotRaw,j,JSON.stringify(j,null,2)));
});
test('actual expected retained staged/old prior and exact original committed forward → rolling-back shape',()=>{
    for(const mode of ['update','repair'] as const){
        const f=inverse(mode),p=new OriginalInverseProjection(),v=p.project(f.input);
        assert.equal(v.staged.manifestSHA256,f.staged.digest);assert.equal(v.restored?.manifestSHA256,f.old!.digest);
        if(mode==='repair')assert.equal(v.staged.manifestSHA256,v.restored?.manifestSHA256);
        else assert.notEqual(v.staged.manifestSHA256,v.restored?.manifestSHA256);
        assert.notEqual(v.staged.transactionId,v.restored?.transactionId);assert.equal(v.forward.prior?.receipt,f.input.nativeForwardExpected.prior?.receipt);
        assert.equal(v.cleanupRaw,f.input.cleanupRaw.toString('utf8'));assert.equal(v.cleanupSHA256,sha(f.input.cleanupRaw));
        assert.equal(v.journalRaw,f.input.rollingBackRaw);assert.equal(v.journalSHA256,sha(f.input.rollingBackRaw));
        assert.equal(v.originalActivation,JSON.parse(v.journalRaw).candidateActivatedAt);assert.ok(Object.isFrozen(v.forward));
        assert.throws(()=>p.project(f.input));
    }
});
test('first-fresh committed inverse expected null old, prior genesis only for actual expected forward generation one',()=>{
    const f=inverse('fresh'),v=new OriginalInverseProjection().project(f.input);
    assert.equal(v.restored,null);assert.equal(v.forward.prior,null);assert.equal(v.forward.generation,1);
    assert.equal(JSON.parse(v.journalRaw).oldDigest,null);
    assert.throws(()=>new OriginalInverseProjection().project({...f.input,nativeForwardExpected:{...f.input.nativeForwardExpected,generation:2}}));
    const u=inverse('update');
    assert.throws(()=>new OriginalInverseProjection().project({...u.input,restoredOld:null}));
    assert.throws(()=>new OriginalInverseProjection().project({...u.input,nativeForwardExpected:{...u.input.nativeForwardExpected,originalJournalSHA256:'0'.repeat(64)}}));
    assert.throws(()=>new OriginalInverseProjection().project({...u.input,nativeForwardExpected:{...u.input.nativeForwardExpected,receipt:u.input.nativeForwardExpected.prior!.receipt}}));
    assert.throws(()=>new OriginalInverseProjection().project({...u.input,nativeForwardExpected:{...u.input.nativeForwardExpected,headSHA256:u.input.nativeForwardExpected.prior!.headSHA256}}));
    const collision=new OriginalInverseProjection();
    assert.throws(()=>collision.project({...u.input,nativeForwardExpected:{...u.input.nativeForwardExpected,
        prior:{...u.input.nativeForwardExpected.prior!,operation:forwardTxn}}}));
    assert.throws(()=>collision.project(u.input));
    assert.throws(()=>new OriginalInverseProjection().project({...u.input,cleanupRaw:Buffer.from('{}')}));
    const rollback={...u.input.rollingBackJournal,operation:'inverse'};
    assert.throws(()=>new OriginalInverseProjection().project({...u.input,rollingBackJournal:rollback,rollingBackRaw:JSON.stringify(rollback,null,2)}));
});
test('caught duplicate projection reentry never publishes and changing activation accessor refuses',()=>{
    const f=inverse(),p=new OriginalInverseProjection();let invoked=0;
    const actual={...f.staged.actual,toJSON(){invoked++;assert.throws(()=>p.project(f.input));return f.staged.actual;}};
    assert.throws(()=>p.project({...f.input,stagedCandidate:{...f.input.stagedCandidate,actual}}));
    assert.equal(invoked,1);assert.throws(()=>p.project(f.input));
    const j=new OriginalInverseProjection();let reads=0;
    const dynamic={...f.input.forwardJournal,get candidateActivatedAt(){reads++;return 1710000000000+reads;}};
    assert.throws(()=>j.project({...f.input,forwardJournal:dynamic}));assert.equal(reads,0);
    assert.throws(()=>j.project(f.input));
    const m=removal(),r=new OriginalRemovalProjection();let caught=0;
    const snapshot={...m.old.actual,toJSON(){caught++;assert.throws(()=>r.project(m.first,m.again,removeTxn,m.snapshotRaw,m.journal,m.raw));return m.old.actual;}};
    assert.throws(()=>r.project({...m.first,current:{...m.first.current,actual:snapshot}},m.again,removeTxn,m.snapshotRaw,m.journal,m.raw));
    assert.equal(caught,1);assert.throws(()=>r.project(m.first,m.again,removeTxn,m.snapshotRaw,m.journal,m.raw));
});
