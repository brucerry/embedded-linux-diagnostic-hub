// Dormant original removal/inverse expected raw evidence; never physical,
// native, registry, account, installer or product authority. This is not a
// generation codec. Actual native current/forward receipt and old/stage
// custody are independent mandatory prerequisites, not caller assertions.
import { createHash } from 'node:crypto';
import path from 'node:path';

const sha=(v:string)=>createHash('sha256').update(v,'utf8').digest('hex');
const HEX=/^[a-f0-9]{64}$/;
const COMMIT=/^[a-f0-9]{40}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const PRODUCT='dev.diagnostichub.desktop';
const PAYLOAD='diagnostic-hub-setup-payload.json';
const UNINSTALLER='Uninstall Diagnostic Hub.exe';
const MAX_MANIFEST=4*1024*1024,MAX_SNAPSHOT=MAX_MANIFEST+65536;
function refuse():never{throw Error('SETUP_GUARDIAN_REMOVE_INVERSE_SOURCE_HELD');}
function digest(v:unknown):v is string{return typeof v==='string'&&HEX.test(v);}
function uuid(v:unknown):v is string{return typeof v==='string'&&UUID.test(v);}
function originalRoot(v:unknown):v is string{
    return typeof v==='string'&&v.length>=4&&v.length<=240&&/^[A-Za-z]:\\/.test(v)&&path.win32.resolve(v)===v;
}
function text(bytes:Buffer,max:number):string{
    if(!Buffer.isBuffer(bytes))return refuse();
    const length=bytes.byteLength;
    if(!Number.isSafeInteger(length)||length<1||length>max)return refuse();
    try{
        const v=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
        if(Buffer.byteLength(v,'utf8')!==length)return refuse();
        return v;
    }catch{return refuse();}
}
function parse<T>(raw:string):T{
    try{return JSON.parse(raw) as T;}catch{return refuse();}
}
function data<T extends object>(v:T,keys:readonly string[],exact=false):T{
    if(!v||Object.getPrototypeOf(v)!==Object.prototype)return refuse();
    const descriptors=Object.getOwnPropertyDescriptors(v);
    if(exact&&JSON.stringify(Reflect.ownKeys(descriptors))!==JSON.stringify(keys))return refuse();
    const out:Record<string,unknown>={};
    for(const key of keys){
        const d=Object.getOwnPropertyDescriptor(descriptors,key)?.value as PropertyDescriptor|undefined;
        if(!d||!('value' in d)||d.enumerable!==true)return refuse();
        Object.defineProperty(out,key,{value:d.value,enumerable:true});
    }
    return out as unknown as T;
}
interface Manifest {
    schemaVersion:number;product:string;layout:string;platform:string;arch:string;
    version:string;sourceCommit:string;entryPoint:string;files:readonly unknown[];
}
interface RecordSource {
    schemaVersion:number;product:string;installationId:string;manifestSHA256:string;profile:string;
}
interface Owner {
    transactionId?:string;schemaVersion:number;product:string;installationId:string;
    root:string;options:{startMenu:boolean;desktop:boolean;launch:boolean};
    integrations:readonly unknown[];
}
interface Owned {record:RecordSource;manifest:Manifest;owner:Owner;digest:string;}
export interface CurrentRawInput {
    readonly actual:unknown; // actual original validated owned()/ownedAtMoved() object
    readonly manifest:Buffer;readonly record:Buffer;readonly owner:Buffer;readonly descriptor:Buffer;
    readonly validatedDescriptor:unknown; // actual original validated source descriptor
}
export interface NativeCurrentExpected {
    readonly root:string;readonly installationId:string;readonly generation:number;
    readonly operation:string;readonly receipt:string;readonly headSHA256:string;
    readonly scopeSHA256:string;readonly ownerSHA256:string;readonly manifestSHA256:string;
}
export interface NativeForwardExpected {
    readonly root:string;readonly installationId:string;readonly transactionId:string;
    readonly generation:number;readonly operation:string;readonly receipt:string;
    readonly headSHA256:string;readonly scopeSHA256:string;
    readonly candidateManifestSHA256:string;readonly candidateOwnerSHA256:string;
    readonly originalJournalSHA256:string;readonly prior:NativeCurrentExpected|null;
}
// All context references above must come from a future actual independent
// current/committed native receipt authority. A fabricated matching data
// object is NOT a current head, ownership, before snapshot, or admission.
interface CurrentExpected {
    readonly kind:'current-raw-expected-only';readonly root:string;readonly installationId:string;
    readonly transactionId:string;readonly version:string;readonly sourceCommit:string;
    readonly manifestSHA256:string;readonly recordSHA256:string;readonly ownerSHA256:string;
    readonly sourceDescriptorBytes:number;readonly sourceDescriptorSHA256:string;
    readonly snapshotRaw:string;readonly snapshotSHA256:string;
}
function winManifest(m:Manifest):void{
    if(!m||m.schemaVersion!==1||m.product!==PRODUCT||m.layout!=='windows-nsis'||m.platform!=='win32'||m.arch!=='x64'||
        m.entryPoint!=='Diagnostic Hub.exe'||typeof m.version!=='string'||!m.version||m.version.length>128||
        typeof m.sourceCommit!=='string'||!COMMIT.test(m.sourceCommit)||!Array.isArray(m.files)||!m.files.length||
        m.files.length>20000)refuse();
}
function row(v:unknown):{kind?:unknown;path?:unknown;bytes?:unknown;sha256?:unknown}{
    if(!v||typeof v!=='object'||Array.isArray(v))return refuse();
    return v;
}
// Only exact original source/record/manifest/owner shape and their actual
// raw strings. Does not infer actual native source root from JS or duplicate
// native typed registry/receipt codec. Candidate stage may have a pending
// owner checkpoint; resolved current/restored old require original registry
// owner observation, with actual native typed receipt checked separately.
function currentRaw(input:CurrentRawInput,mode:'resolved'|'forward-stage'):CurrentExpected{
    input=data(input,['actual','manifest','record','owner','descriptor','validatedDescriptor']);
    const manifestRaw=text(input.manifest,MAX_MANIFEST), recordRaw=text(input.record,16384),
        ownerRaw=text(input.owner,65536), descriptorRaw=text(input.descriptor,MAX_MANIFEST);
    const manifest=parse<Manifest>(manifestRaw),record=parse<RecordSource>(recordRaw),owner=parse<Owner>(ownerRaw),
        descriptor=parse<Manifest>(descriptorRaw);
    winManifest(manifest);winManifest(descriptor);
    if(!record||!owner||manifestRaw!==JSON.stringify(manifest)||recordRaw!==JSON.stringify(record)||
        descriptorRaw!==JSON.stringify(descriptor,null,2)||descriptorRaw!==JSON.stringify(input.validatedDescriptor,null,2)||
        (mode==='resolved'?ownerRaw!==JSON.stringify(owner,null,2):
            ownerRaw!==JSON.stringify(owner)&&ownerRaw!==JSON.stringify(owner,null,2))||
        manifest.files.length!==descriptor.files.length+2||
        JSON.stringify({...manifest,files:manifest.files.slice(0,-2)})!==JSON.stringify(descriptor))refuse();
    const ds=Buffer.byteLength(descriptorRaw,'utf8'),dh=sha(descriptorRaw),mh=sha(manifestRaw);
    const d=row(manifest.files[manifest.files.length-2]),u=row(manifest.files[manifest.files.length-1]);
    if(descriptor.files.some(v=>[PAYLOAD,UNINSTALLER].includes(String(row(v).path)))||
        d.kind!=='file'||d.path!==PAYLOAD||d.bytes!==ds||d.sha256!==dh||
        u.kind!=='file'||u.path!==UNINSTALLER||typeof u.bytes!=='number'||!Number.isSafeInteger(u.bytes)||
        u.bytes<1||u.bytes>1024*1024*1024||!digest(u.sha256))refuse();
    const id=record.installationId,tx=owner.transactionId,root=owner.root;
    if(!uuid(id)||!uuid(tx)||id===tx||!originalRoot(root)||
        record.schemaVersion!==1||record.product!==PRODUCT||record.profile!=='dedicated'||record.manifestSHA256!==mh||
        owner.schemaVersion!==1||owner.product!==PRODUCT||owner.installationId!==id||
        !Array.isArray(owner.integrations)||owner.integrations.length>4)refuse();
    if(!owner.options||Reflect.ownKeys(owner.options).length!==3)refuse();
    const opts=data(owner.options,['startMenu','desktop','launch']);
    if(typeof opts.startMenu!=='boolean'||typeof opts.desktop!=='boolean'||typeof opts.launch!=='boolean')refuse();
    const registry=owner.integrations.filter(v=>row(v).kind==='registry');
    if((mode==='resolved'&&registry.length!==1)||registry.length>1)refuse();
    if(registry.length){
        const v=registry[0] as {path?:unknown;values?:{InstallLocation?:unknown;DisplayVersion?:unknown}};
        if(v.path!=='Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DiagnosticHub-'+id||
            v.values?.InstallLocation!==root||v.values?.DisplayVersion!==manifest.version)refuse();
    }
    // The exact frozen owned() return order is record/manifest/owner/digest.
    const snapshotRaw=JSON.stringify({record,manifest,owner,digest:mh});
    if(Buffer.byteLength(snapshotRaw,'utf8')>MAX_SNAPSHOT||JSON.stringify(input.actual)!==snapshotRaw)refuse();
    return Object.freeze({kind:'current-raw-expected-only',root,installationId:id,transactionId:tx,
        version:manifest.version,sourceCommit:manifest.sourceCommit,manifestSHA256:mh,recordSHA256:sha(recordRaw),
        ownerSHA256:sha(ownerRaw),sourceDescriptorBytes:ds,sourceDescriptorSHA256:dh,
        snapshotRaw,snapshotSHA256:sha(snapshotRaw)});
}
function priorFor(v:NativeCurrentExpected,c:CurrentExpected):Readonly<NativeCurrentExpected>{
    const a=data(v,['root','installationId','generation','operation','receipt','headSHA256','scopeSHA256','ownerSHA256','manifestSHA256']);
    if(a.root!==c.root||a.installationId!==c.installationId||!Number.isSafeInteger(a.generation)||a.generation<1||a.generation>=255||
        !uuid(a.operation)||a.operation===c.installationId||a.operation===c.transactionId||
        ![a.receipt,a.headSHA256,a.scopeSHA256].every(digest)||a.ownerSHA256!==c.ownerSHA256||a.manifestSHA256!==c.manifestSHA256)refuse();
    return Object.freeze({root:a.root,installationId:a.installationId,generation:a.generation,operation:a.operation,
        receipt:a.receipt,headSHA256:a.headSHA256,scopeSHA256:a.scopeSHA256,ownerSHA256:a.ownerSHA256,manifestSHA256:a.manifestSHA256});
}
interface RemoveProbe {
    root:string;state:string;installedVersion:string|null;candidateVersion:string;reviewToken:string;
}
export interface RemoveReviewInput {
    readonly probe:RemoveProbe;readonly originalReviewRaw:string;readonly reviewToken:string;readonly consent:boolean;
    readonly actualValidatedCandidate:unknown; // actual original source candidate only; not removed owner
    readonly current:CurrentRawInput;readonly nativePriorExpected:NativeCurrentExpected;
}
interface RemoveReviewExpected {
    readonly current:CurrentExpected;readonly prior:Readonly<NativeCurrentExpected>;
    readonly reviewRaw:string;readonly reviewToken:string;readonly candidateSHA256:string;
}
function removalReview(v:RemoveReviewInput):RemoveReviewExpected{
    v=data(v,['probe','originalReviewRaw','reviewToken','consent','actualValidatedCandidate','current','nativePriorExpected']);
    const probe=data(v.probe,['root','state','installedVersion','candidateVersion','reviewToken']);
    const c=currentRaw(v.current,'resolved'),prior=priorFor(v.nativePriorExpected,c);
    const candidateRaw=JSON.stringify(v.actualValidatedCandidate);
    if(typeof candidateRaw!=='string')refuse();
    const actualCandidate=parse<Manifest>(candidateRaw);winManifest(actualCandidate);
    const candidateSHA256=sha(candidateRaw);
    const raw=JSON.stringify({root:c.root,digest:c.manifestSHA256,id:c.installationId,candidate:candidateSHA256,journal:null});
    if(v.consent!==true||probe.state!=='owned'||probe.root!==c.root||probe.installedVersion!==c.version||
        probe.candidateVersion!==actualCandidate.version||v.originalReviewRaw!==raw||
        v.reviewToken!==probe.reviewToken||probe.reviewToken!==sha(raw)||
        Buffer.byteLength(raw,'utf8')>8192)refuse();
    return Object.freeze({current:c,prior,reviewRaw:raw,reviewToken:probe.reviewToken,candidateSHA256});
}
export interface RemovalPreparedExpected {
    readonly kind:'remove-prepared-expected-only';
    readonly review:RemoveReviewExpected;readonly transactionId:string;
    readonly snapshotRaw:string;readonly snapshotSHA256:string;
    readonly journalRaw:string;readonly journalSHA256:string;
}
// Bind the distinct actual original pre/post-acquire probes and current old
// raw snapshots; actual native acquired held lock and independently current
// receipt must be verified outside. One-shot on any attempt including reentry.
export class OriginalRemovalProjection {
    #state:'idle'|'active'|'done'|'refused'='idle';
    project(first:RemoveReviewInput,again:RemoveReviewInput,actualTransactionId:string,
        actualSnapshotRaw:Buffer,actualJournal:unknown,originalJournalRaw:string):RemovalPreparedExpected {
        if(this.#state!=='idle'){this.#state='refused';return refuse();}
        this.#state='active';
        try{
            first=data(first,['probe','originalReviewRaw','reviewToken','consent','actualValidatedCandidate','current','nativePriorExpected']);
            again=data(again,['probe','originalReviewRaw','reviewToken','consent','actualValidatedCandidate','current','nativePriorExpected']);
            const firstCurrent=data(first.current,['actual','manifest','record','owner','descriptor','validatedDescriptor']);
            const againCurrent=data(again.current,['actual','manifest','record','owner','descriptor','validatedDescriptor']);
            if(first.probe===again.probe||firstCurrent.actual===againCurrent.actual)refuse();
            const a=removalReview({...first,current:firstCurrent}),b=removalReview({...again,current:againCurrent}),c=a.current;
            if(JSON.stringify(a)!==JSON.stringify(b)||!uuid(actualTransactionId)||
                [c.installationId,c.transactionId,a.prior.operation].includes(actualTransactionId))refuse();
            const snapshotRaw=text(actualSnapshotRaw,MAX_SNAPSHOT);
            if(snapshotRaw!==c.snapshotRaw)refuse();
            const snapshotSHA256=sha(snapshotRaw);
            // Frozen remove-prepared original raw order; no activation or
            // cleanup key, old and candidate both actual removed old digest.
            const expected={schemaVersion:1,product:PRODUCT,transactionId:actualTransactionId,
                installationId:c.installationId,root:c.root,candidateDigest:c.manifestSHA256,
                candidateVersion:c.version,oldDigest:c.manifestSHA256,operation:'remove',
                removalSnapshotSHA256:snapshotSHA256,phase:'remove-prepared'};
            const raw=JSON.stringify(expected,null,2), observed=data(actualJournal as typeof expected,Object.keys(expected),true);
            if(originalJournalRaw!==raw||JSON.stringify(observed,null,2)!==raw||
                JSON.stringify(actualJournal,null,2)!==raw||Buffer.byteLength(raw,'utf8')>16384||this.#state!=='active')refuse();
            const result=Object.freeze({kind:'remove-prepared-expected-only' as const,review:a,
                transactionId:actualTransactionId,snapshotRaw,snapshotSHA256,journalRaw:raw,journalSHA256:sha(raw)});
            this.#state='done';return result;
        }catch(error){this.#state='refused';throw error;}
    }
}
// Forward prior must be an actual committed native head/receipt from the same
// root/UUID, bound to exact original candidate-active journal; not a guessed
// postimage. Old native prior (if any) comes from the original authenticated
// forward predecessor history, not from JS old owner file.
export interface InverseRawInput {
    readonly forwardJournal:unknown;readonly forwardJournalRaw:string;
    readonly nativeForwardExpected:NativeForwardExpected;
    readonly stagedCandidate:CurrentRawInput;readonly restoredOld:CurrentRawInput|null;
    readonly cleanupRaw:Buffer;readonly cleanupLedger:unknown;
    readonly rollingBackJournal:unknown;readonly rollingBackRaw:string;
}
export interface InverseExpected {
    readonly kind:'inverse-rolling-back-expected-only';
    readonly root:string;readonly installationId:string;readonly transactionId:string;
    readonly staged:CurrentExpected;readonly restored:CurrentExpected|null;
    readonly forward:Readonly<NativeForwardExpected>;
    readonly cleanupRaw:string;readonly cleanupSHA256:string;
    readonly journalRaw:string;readonly journalSHA256:string;
    readonly originalActivation:number;
}
export class OriginalInverseProjection {
    #state:'idle'|'active'|'done'|'refused'='idle';
    project(v:InverseRawInput):InverseExpected{
        if(this.#state!=='idle'){this.#state='refused';return refuse();}
        this.#state='active';
        try{
            v=data(v,['forwardJournal','forwardJournalRaw','nativeForwardExpected','stagedCandidate','restoredOld','cleanupRaw','cleanupLedger','rollingBackJournal','rollingBackRaw']);
            const staged=currentRaw(v.stagedCandidate,'forward-stage'),
                restored=v.restoredOld===null?null:currentRaw(v.restoredOld,'resolved');
            const n=data(v.nativeForwardExpected,['root','installationId','transactionId','generation','operation','receipt','headSHA256',
                'scopeSHA256','candidateManifestSHA256','candidateOwnerSHA256','originalJournalSHA256','prior']);
            if(n.root!==staged.root||n.installationId!==staged.installationId||n.transactionId!==staged.transactionId||
                !uuid(n.operation)||n.operation===staged.transactionId||n.operation===staged.installationId||
                !Number.isSafeInteger(n.generation)||n.generation<1||n.generation>=255||
                ![n.receipt,n.headSHA256,n.scopeSHA256,n.originalJournalSHA256].every(digest)||
                n.candidateManifestSHA256!==staged.manifestSHA256||n.candidateOwnerSHA256!==staged.ownerSHA256)refuse();
            const prior=restored===null?
                (n.prior===null&&n.generation===1?null:refuse()):
                (n.prior&&restored.root===staged.root&&restored.installationId===staged.installationId&&
                    restored.transactionId!==staged.transactionId?priorFor(n.prior,restored):refuse());
            if(prior&&(n.generation!==prior.generation+1||n.scopeSHA256!==prior.scopeSHA256||
                staged.transactionId===prior.operation||n.operation===prior.operation||
                n.operation===restored?.transactionId||n.receipt===prior.receipt||n.headSHA256===prior.headSHA256))refuse();
            const base={schemaVersion:1,product:PRODUCT,transactionId:staged.transactionId,installationId:staged.installationId,
                root:staged.root,candidateDigest:staged.manifestSHA256,candidateVersion:staged.version,
                oldDigest:restored?.manifestSHA256??null,phase:'candidate-active',candidateActivatedAt:0};
            const original=data(v.forwardJournal as typeof base,Object.keys(base),true),activatedAt=original.candidateActivatedAt;
            if(typeof activatedAt!=='number'||!Number.isSafeInteger(activatedAt)||activatedAt<=0)refuse();
            const forwardRaw=JSON.stringify({...base,candidateActivatedAt:activatedAt},null,2);
            if(v.forwardJournalRaw!==forwardRaw||JSON.stringify(original,null,2)!==forwardRaw||
                JSON.stringify(v.forwardJournal,null,2)!==forwardRaw||Buffer.byteLength(forwardRaw,'utf8')>16384||
                sha(forwardRaw)!==n.originalJournalSHA256)refuse();
            const ledger={schemaVersion:1,product:PRODUCT,transactionId:staged.transactionId,
                installationId:staged.installationId,root:staged.root,mode:'rollback',slot:'stage',owned:parse<Owned>(staged.snapshotRaw)};
            const cleanupRaw=text(v.cleanupRaw,MAX_SNAPSHOT);
            if(cleanupRaw!==JSON.stringify(ledger,null,2)||JSON.stringify(v.cleanupLedger,null,2)!==cleanupRaw)refuse();
            const cleanupSHA256=sha(cleanupRaw);
            // Frozen original journal changes existing phase and appends
            // cleanupSHA256 AFTER original activation timestamp. No new
            // operation/inverse generation fields in original schema1.
            const rolling={...base,phase:'rolling-back',candidateActivatedAt:activatedAt,cleanupSHA256};
            const raw=JSON.stringify(rolling,null,2), observed=data(v.rollingBackJournal as typeof rolling,Object.keys(rolling),true);
            if(v.rollingBackRaw!==raw||JSON.stringify(observed,null,2)!==raw||JSON.stringify(v.rollingBackJournal,null,2)!==raw||
                Buffer.byteLength(raw,'utf8')>16384||this.#state!=='active')refuse();
            const forward=Object.freeze({root:n.root,installationId:n.installationId,transactionId:n.transactionId,
                generation:n.generation,operation:n.operation,receipt:n.receipt,headSHA256:n.headSHA256,scopeSHA256:n.scopeSHA256,
                candidateManifestSHA256:n.candidateManifestSHA256,candidateOwnerSHA256:n.candidateOwnerSHA256,
                originalJournalSHA256:n.originalJournalSHA256,prior});
            const result=Object.freeze({kind:'inverse-rolling-back-expected-only' as const,root:staged.root,
                installationId:staged.installationId,transactionId:staged.transactionId,staged,restored,forward,
                cleanupRaw,cleanupSHA256,journalRaw:raw,journalSHA256:sha(raw),originalActivation:activatedAt});
            this.#state='done';return result;
        }catch(error){this.#state='refused';throw error;}
    }
}
