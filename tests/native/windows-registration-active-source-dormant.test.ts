import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { projectOriginalDescriptor, projectOriginalActive } from './windows-registration-active-source-dormant.ts';
import type { FreshAccepted } from './windows-registration-fresh-review-dormant.ts';

const sha = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
const candidate = {version:'0.6.0',sourceCommit:'a'.repeat(40),files:[]};
const accepted: FreshAccepted = Object.freeze({
    root:'C:\\Users\\Fixture\\Hub',reviewPreimage:'fixture',
    reviewToken:'b'.repeat(64),candidateDigest:sha(JSON.stringify(candidate)),
    action:'install',consent:true,choices:Object.freeze({startMenu:true,desktop:false,launch:false}),
    singletonKey:'c'.repeat(64),singletonProfile:'fixture',
});
const raw = Buffer.from(JSON.stringify(candidate,null,2));
const rawValidated = JSON.parse(raw.toString('utf8'));
const descriptor = projectOriginalDescriptor(accepted,candidate,rawValidated,raw);
const row={kind:'file',path:'diagnostic-hub-setup-payload.json',bytes:raw.byteLength,sha256:sha(raw)};
const manifestRaw = JSON.stringify({...candidate,files:[row]});
const txn='11111111-1111-4111-8111-111111111111';
const id='22222222-2222-4222-8222-222222222222';
const journal = {
    schemaVersion:1 as const,product:'dev.diagnostichub.desktop',transactionId:txn,
    installationId:id,root:accepted.root,candidateDigest:sha(manifestRaw),
    candidateVersion:candidate.version,oldDigest:null,phase:'candidate-active',
    candidateActivatedAt:1710000000000,
};
test('exact original expected bytes, separate raw/canonical/active digests',()=>{
    const p=projectOriginalActive(accepted,descriptor,journal,manifestRaw,txn,id);
    assert.equal(p.originalAccepted,accepted);
    assert.equal(p.journalRaw,JSON.stringify(journal,null,2));
    assert.equal(p.journalSHA256,sha(p.journalRaw));
    assert.equal(p.sourceDescriptorSHA256,sha(raw));
    assert.equal(descriptor.sourceDescriptorBytes,raw.byteLength);
    assert.equal(p.sourceDescriptorBytes,raw.byteLength);
    assert.equal(p.sourceCandidateSHA256,accepted.candidateDigest);
    assert.notEqual(p.sourceDescriptorSHA256,p.sourceCandidateSHA256);
    assert.notEqual(p.candidateDigest,p.sourceCandidateSHA256);
    assert.equal(p.activatedAt,journal.candidateActivatedAt);
    assert.equal(p.sourceCommit,candidate.sourceCommit);
    assert.ok(Object.isFrozen(p));
});
test('raw validated candidate and accepted preimage must agree',()=>{
    assert.throws(()=>projectOriginalDescriptor(accepted,candidate,{...rawValidated,sourceCommit:'d'.repeat(40)},raw));
    assert.throws(()=>projectOriginalDescriptor({...accepted,candidateDigest:'0'.repeat(64)},candidate,rawValidated,raw));
    assert.throws(()=>projectOriginalDescriptor(accepted,candidate,rawValidated,Buffer.alloc(0)));
    assert.throws(()=>projectOriginalDescriptor(accepted,candidate,rawValidated,Buffer.alloc(4*1024*1024+1)));
});
test('fresh post-save state and exact journal identity are required',()=>{
    for(const altered of [
        {...journal,phase:'prepared'}, {...journal,oldDigest:'e'.repeat(64)},
        {...journal,root:'C:\\Other'}, {...journal,transactionId:id},
        {...journal,installationId:txn}, {...journal,candidateVersion:'0.5.2'},
        {...journal,candidateActivatedAt:0}, {...journal,candidateActivatedAt:1.5},
        {...journal,candidateActivatedAt:Infinity}, {...journal,cleanupSHA256:'f'.repeat(64)},
        {...journal,candidateDigest:'0'.repeat(64)},
    ]) assert.throws(()=>projectOriginalActive(accepted,descriptor,altered,manifestRaw,txn,id));
    assert.throws(()=>projectOriginalActive(accepted,descriptor,journal,manifestRaw+' ',txn,id));
    assert.throws(()=>projectOriginalActive(accepted,descriptor,journal,manifestRaw,txn,txn));
});
test('snapshot not changed with mutable source descriptor Buffer',()=>{
    const b=Buffer.from(raw), d=projectOriginalDescriptor(accepted,candidate,rawValidated,b);
    b.fill(0);
    assert.equal(d.sourceDescriptorSHA256,sha(raw));
    assert.ok(Object.isFrozen(d));
    assert.equal(d.sourceDescriptorBytes,raw.byteLength);
});
test('exact bounded descriptor length and hash agree with unique actual manifest row',()=>{
    for(const length of [0,1.5,Infinity,-1,raw.byteLength+1,4*1024*1024+1])
        assert.throws(()=>projectOriginalActive(accepted,{...descriptor,sourceDescriptorBytes:length},journal,manifestRaw,txn,id));
    assert.throws(()=>projectOriginalActive(accepted,{...descriptor,sourceDescriptorSHA256:'e'.repeat(64)},journal,manifestRaw,txn,id));
    for(const files of [[],[row,row],[{...row,kind:'link'}],[{...row,bytes:row.bytes+1}],[{...row,sha256:'f'.repeat(64)}]]) {
        const m=JSON.stringify({...candidate,files});
        assert.throws(()=>projectOriginalActive(accepted,descriptor,{...journal,candidateDigest:sha(m)},m,txn,id));
    }
});
