import { decodeRegistrationIntentBytes } from './windows-registration-intent.mjs';
import { proposeRegistrationGeneration } from './windows-registration-generation.mjs';

// Dormant product-journal role policy V1. Stricter than the generic logical
// generation algebra. No FS, registry, journal reader, commit or permission.
// Independent held actual journal/owner/payload and complete actual history
// must be provided by a future authority; these bytes alone prove none of it.
const MAX_INTENT = 65536;
const MAX_RECEIPT_COPY = 65664; // proposal revalidates its tighter exact envelope bound.
const MAX_HEAD = 2048;
const MAX_RETAINED = 255; // existing draft history bound; no approved compaction.
const DIGEST=/^[0-9a-f]{64}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const JOURNAL_FIELDS=[
    'policyVersion','account','installationId','transactionId','root','kind','direction',
    'candidateDigest','candidateVersion','oldDigest','oldVersion',
];
const fail=()=>{throw Error('Registration journal policy refused.');};
const keys=(v,k)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
    Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const digest=v=>typeof v==='string'&&DIGEST.test(v);
const uuid=v=>typeof v==='string'&&UUID.test(v);
const version=v=>typeof v==='string'&&v.length>0&&v.length<=128;
const copy=(b,max)=>{
    if(!Buffer.isBuffer(b)||b.length===0||b.length>max)fail();
    return Buffer.from(b);
};
function selection(j) {
    if(!keys(j,JOURNAL_FIELDS))fail();
    // Project selected immutable scalar facts only. They are not a persisted
    // legacy schema-1 journal or an assertion that a phase is authorized.
    const k={};
    for(const name of JOURNAL_FIELDS)k[name]=j[name];
    if(k.policyVersion!==1||!uuid(k.installationId)||!uuid(k.transactionId)||
        typeof k.account!=='string'||typeof k.root!=='string'||
        !['install','remove'].includes(k.kind)||!['forward','inverse'].includes(k.direction)||
        !digest(k.candidateDigest)||!version(k.candidateVersion)||
        (k.oldDigest===null?k.oldVersion!==null:!digest(k.oldDigest)||!version(k.oldVersion)))fail();
    return k;
}
const imageVersion=image=>image===null?null:image[2][2];

// All arguments came from a fully validated canonical generation proposal.
// This restricts durable *committed* selected installation lineage, not
// attempted or aborted historical UUIDs that are absent from this receipt set.
function journalRoles(i, previous, operations, transactions) {
    if(operations.has(i.transaction)||transactions.has(i.operation)||operations.has(i.operation))fail();
    if(i.action==='inverse'){
        if(!previous||previous.transaction!==i.transaction||
            !['fresh','repair'].includes(previous.action)||i.inverseOf!==previous.operation||
            transactions.get(i.transaction)!=='forward')fail();
        transactions.set(i.transaction,'inverse'); // terminal in this first product policy.
    }else{
        if(!['fresh','repair','remove'].includes(i.action)||transactions.has(i.transaction))fail();
        transactions.set(i.transaction,'forward');
    }
    operations.add(i.operation);
}

function bindSelectedJournal(i, previous, previousBefore, j) {
    if(i.account!==j.account||i.installation!==j.installationId||
        i.transaction!==j.transactionId||i.root!==j.root)fail();
    const preVersion=imageVersion(i.pre),postVersion=imageVersion(i.post);
    if(j.kind==='remove'){
        // Existing frozen remove recovery resumes removal; it cannot restore
        // already-deleted payload. Native tombstone effect precedes file loss.
        if(j.direction!=='forward'||i.action!=='remove'||j.oldDigest===null||
            j.candidateDigest!==j.oldDigest||j.candidateVersion!==j.oldVersion||
            preVersion!==j.candidateVersion||postVersion!==null||
            previous?.payload!==j.oldDigest||i.payload!==j.oldDigest)fail();
        return;
    }
    if(j.direction==='forward'){
        const initial=j.oldDigest===null;
        if(i.action!==(initial?'fresh':'repair')||preVersion!==j.oldVersion||
            postVersion!==j.candidateVersion||i.payload!==j.candidateDigest||
            (initial?previous!==null:previous?.payload!==j.oldDigest))fail();
        return;
    }
    // Exactly one immediate inverse for the same still-selected failed install
    // journal. The payload restored from a prior successful installation keeps
    // its original payload-owner transaction; receipt operation is independent.
    const initial=j.oldDigest===null;
    if(i.action!=='inverse'||!previous||previous.transaction!==j.transactionId||
        previous.action!==(initial?'fresh':'repair')||
        previous.payload!==j.candidateDigest||imageVersion(previous.post)!==j.candidateVersion||
        imageVersion(previous.pre)!==j.oldVersion||preVersion!==j.candidateVersion||
        postVersion!==j.oldVersion||i.payload!==(initial?j.candidateDigest:j.oldDigest)||
        (initial?previousBefore!==null:previousBefore?.payload!==j.oldDigest))fail();
}

/**
 * Prototype V1 logical binding only. The selected journal fields must come
 * from independently verified actual durable v2 maintenance state and exact
 * retained manifest/owner identities under the held root lock. This function
 * does NOT mint UUIDs, approve a phase, prove physical authority, dispatch,
 * reconcile an unknown transaction, or authorize a role from historical text.
 */
export function proposeJournalBoundRegistrationGeneration(input) {
    try{
        if(!keys(input,['intentBytes','intentDigest','currentHead','retainedReceipts','journalSelection']))fail();
        const receipts=input.retainedReceipts;
        if(!Array.isArray(receipts)||receipts.length>MAX_RETAINED)fail();
        // Own one stable byte snapshot before both stages. No await or IO.
        const snapshot={
            intentBytes:copy(input.intentBytes,MAX_INTENT),
            intentDigest:input.intentDigest,
            currentHead:input.currentHead===null?null:copy(input.currentHead,MAX_HEAD),
            retainedReceipts:[],
        };
        for(let n=0;n<receipts.length;++n)snapshot.retainedReceipts.push(copy(receipts[n],MAX_RECEIPT_COPY));
        const j=selection(input.journalSelection);
        // Exact existing codec already verifies every immutable receipt,
        // canonical bytes/hashes, complete predecessor chain, scope/preimage,
        // proposed inverse, head equality and no operation reuse.
        const draft=proposeRegistrationGeneration(snapshot);
        const i=decodeRegistrationIntentBytes(snapshot.intentBytes);
        const operations=new Set(),transactions=new Map();
        let previous=null,previousBefore=null;
        for(const receipt of snapshot.retainedReceipts){
            // This is only the role projection of the SAME already validated
            // immutable bytes; do not create a second canonical receipt parser.
            const record=JSON.parse(receipt.toString('utf8')).intent;
            journalRoles(record,previous,operations,transactions);
            previousBefore=previous;
            previous=record;
        }
        journalRoles(i,previous,operations,transactions);
        bindSelectedJournal(i,previous,previousBefore,j);
        return Object.freeze({...draft,journalPolicyVersion:1,qualification:'unqualified'});
    }catch{fail();}
}
