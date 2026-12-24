// Dormant original owned Setup lifecycle expected evidence; no physical,
// registry, native, SDK, installer or product authority. All supplied
// observations must come from the actual private original engine; native
// current-generation, original package and physical custody are separate.
import { createHash } from 'node:crypto';
import path from 'node:path';

const sha = (v: string | Uint8Array) => createHash('sha256').update(v).digest('hex');
const HEX = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const PRODUCT = 'dev.diagnostichub.desktop';
const PAYLOAD = 'diagnostic-hub-setup-payload.json';
const UNINSTALLER = 'Uninstall Diagnostic Hub.exe';
const MAX_DESCRIPTOR = 4 * 1024 * 1024;
function refuse(): never { throw Error('SETUP_GUARDIAN_OWNED_SOURCE_HELD'); }

interface Manifest {
    schemaVersion: number; product: string; layout: string; platform: string; arch: string;
    version: string; sourceCommit: string; entryPoint: string; files: readonly unknown[];
}
interface RecordSource {
    schemaVersion: number; product: string; installationId: string; manifestSHA256: string; profile: string;
}
interface Options { startMenu: boolean; desktop: boolean; launch: boolean; }
interface Owner {
    transactionId?: string; schemaVersion: number; product: string; installationId: string;
    root: string; options: Options; integrations: readonly unknown[];
}
interface OwnedSource { record: RecordSource; manifest: Manifest; owner: Owner; digest: string; }
interface Probe {
    root: string; state: string; installedVersion: string | null;
    candidateVersion: string; actions: readonly string[]; reviewToken: string; needsRepair: boolean;
}
// Expected reference supplied by the future actual independent native
// current-generation/owner resolution, never a trusted caller assertion or
// proof of a receipt from bytes. Legacy genesis and null prior refuse.
export interface PriorExpected {
    readonly root: string;
    readonly installationId: string;
    readonly generation: number;
    readonly operation: string;
    readonly receipt: string;
    readonly headSHA256: string;
    readonly scopeSHA256: string;
    readonly ownerSHA256: string;
    readonly manifestSHA256: string;
}
interface OldBytes {
    manifest: Buffer; record: Buffer; owner: Buffer; descriptor: Buffer;
    // Actual original validateInstallationManifest of exact raw descriptor.
    validatedDescriptor: Manifest;
}
interface DescriptorExpected {
    readonly sourceCommit: string; readonly version: string;
    readonly sourceCandidateSHA256: string;
    readonly sourceDescriptorBytes: number; readonly sourceDescriptorSHA256: string;
    readonly installedManifestSHA256: string;
}
export interface OwnedReviewExpected {
    readonly kind: 'owned-expected-only';
    readonly action: 'update' | 'repair'; readonly root: string;
    readonly installationId: string; readonly oldTransactionId: string;
    readonly old: DescriptorExpected; readonly oldRecordSHA256: string;
    readonly oldOwnerSHA256: string; readonly prior: PriorExpected;
    readonly originalReviewRaw: string; readonly reviewToken: string;
    readonly candidateVersion: string; readonly candidateSHA256: string;
    readonly choices: Readonly<Options>;
}
export interface PreparedOwnedExpected {
    readonly kind: 'owned-prepared-expected-only';
    readonly review: OwnedReviewExpected;
    readonly transactionId: string;
    readonly candidate: DescriptorExpected;
    readonly newRecordSHA256: string; readonly newOwnerSHA256: string;
}
type OriginalPhase = 'copying' | 'prepared' | 'old-retained' | 'candidate-active';
interface OriginalJournal {
    schemaVersion: number; product: string; transactionId: string; installationId: string;
    root: string; candidateDigest: string; candidateVersion: string;
    oldDigest: string | null; phase: string; candidateActivatedAt?: number;
}
export interface OwnedJournalExpected {
    readonly kind: 'owned-journal-expected-only';
    readonly prepared: PreparedOwnedExpected; readonly phase: OriginalPhase;
    readonly raw: string; readonly rawSHA256: string; readonly activatedAt: number | null;
}
const originalProbes=new WeakMap<OwnedReviewExpected,Probe>();
const checkedReviews=new WeakSet<OwnedReviewExpected>();
const readyReviews=new WeakSet<OwnedReviewExpected>();
const usedReviews=new WeakSet<OwnedReviewExpected>();
const refusedReviews=new WeakSet<OwnedReviewExpected>();
const preparedExpected=new WeakSet<PreparedOwnedExpected>();
const usedPrepared=new WeakSet<PreparedOwnedExpected>();
const refusedPrepared=new WeakSet<PreparedOwnedExpected>();
function refuseReview(review: OwnedReviewExpected): never {
    // Only a genuine expected object issued by this module can be poisoned.
    // Its readiness is irrevocably removed, even if the caller catches error.
    if(originalProbes.has(review)){refusedReviews.add(review);readyReviews.delete(review);}
    return refuse();
}
function ownData<T extends object>(value:T,keys:readonly string[],exact=false):T {
    if(!value||Object.getPrototypeOf(value)!==Object.prototype)return refuse();
    const descriptors=Object.getOwnPropertyDescriptors(value);
    if(exact&&JSON.stringify(Reflect.ownKeys(descriptors))!==JSON.stringify(keys))return refuse();
    const out:Record<string,unknown>={};
    for(const key of keys){
        const d=Object.getOwnPropertyDescriptor(descriptors,key)?.value as PropertyDescriptor|undefined;
        if(!d||!('value' in d)||d.enumerable!==true)return refuse();
        Object.defineProperty(out,key,{value:d.value,enumerable:true});
    }
    return out as unknown as T;
}
function parseOriginal<T>(raw:string):T {
    try{return JSON.parse(raw) as T;}catch{return refuse();}
}
function rawText(bytes: Buffer, max: number): string {
    if(!Buffer.isBuffer(bytes))return refuse();
    const length=bytes.byteLength;
    if(!Number.isSafeInteger(length)||length<1||length>max)return refuse();
    try {
        const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
        if(Buffer.byteLength(text,'utf8')!==length)return refuse();
        return text;
    }catch{return refuse();}
}
function winManifest(m: Manifest): void {
    if (!m || m.schemaVersion !== 1 || m.product !== PRODUCT || m.layout !== 'windows-nsis' ||
        m.platform !== 'win32' || m.arch !== 'x64' || m.entryPoint !== 'Diagnostic Hub.exe' ||
        typeof m.version !== 'string' || !m.version || m.version.length > 128 ||
        typeof m.sourceCommit!=='string'||!COMMIT.test(m.sourceCommit) || !Array.isArray(m.files) || !m.files.length ||
        m.files.length > 20000) refuse();
}
function row(v: unknown): {kind?: unknown;path?: unknown;bytes?: unknown;sha256?: unknown} {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return refuse();
    return v;
}
function descriptorExpected(
    source: Manifest, raw: Buffer, installed: Manifest, installedRaw: string,
): DescriptorExpected {
    // Derive every outward field from the same immutable raw-byte text
    // snapshot, not from changed caller getters after verified serialization.
    const descriptorRaw=rawText(raw,MAX_DESCRIPTOR), descriptorBytes=Buffer.byteLength(descriptorRaw,'utf8');
    const descriptorSha=sha(descriptorRaw);
    if (descriptorRaw !== JSON.stringify(source, null, 2) || installedRaw !== JSON.stringify(installed) ||
        descriptorBytes<1 || descriptorBytes>MAX_DESCRIPTOR || Buffer.byteLength(installedRaw,'utf8')>MAX_DESCRIPTOR)refuse();
    const sourceSnapshot=parseOriginal<Manifest>(descriptorRaw),installedSnapshot=parseOriginal<Manifest>(installedRaw);
    winManifest(sourceSnapshot);winManifest(installedSnapshot);
    if(installedSnapshot.files.length!==sourceSnapshot.files.length+2||
        JSON.stringify({...installedSnapshot,files:installedSnapshot.files.slice(0,-2)})!==JSON.stringify(sourceSnapshot))refuse();
    const p = row(installedSnapshot.files[installedSnapshot.files.length-2]), u = row(installedSnapshot.files[installedSnapshot.files.length-1]);
    if (sourceSnapshot.files.some(f => [PAYLOAD,UNINSTALLER].includes(String(row(f).path))) ||
        p.kind !== 'file' || p.path !== PAYLOAD || p.bytes !== descriptorBytes || p.sha256 !== descriptorSha ||
        u.kind !== 'file' || u.path !== UNINSTALLER || typeof u.bytes !== 'number' ||
        !Number.isSafeInteger(u.bytes) || u.bytes < 1 || u.bytes > 1024*1024*1024 ||
        typeof u.sha256 !== 'string' || !HEX.test(u.sha256)) refuse();
    return Object.freeze({
        sourceCommit: sourceSnapshot.sourceCommit, version: sourceSnapshot.version,
        sourceCandidateSHA256: sha(JSON.stringify(sourceSnapshot)),
        sourceDescriptorBytes: descriptorBytes, sourceDescriptorSHA256: descriptorSha,
        installedManifestSHA256: sha(installedRaw),
    });
}
function recordExact(record: RecordSource, raw: Buffer, id: string, manifestSha: string): string {
    const text=rawText(raw,16384);
    if(text!==JSON.stringify(record))refuse();
    const r=parseOriginal<RecordSource>(text);
    if (!r||r.schemaVersion !== 1 || r.product !== PRODUCT || r.profile !== 'dedicated' ||
        r.installationId !== id || r.manifestSHA256 !== manifestSha)refuse();
    return sha(text);
}
function selected(choices: Options): Readonly<Options> {
    const p = Object.getOwnPropertyDescriptors(choices);
    if (Object.getPrototypeOf(choices) !== Object.prototype ||
        Reflect.ownKeys(p).length !== 3 || !['startMenu','desktop','launch'].every(k => {
            const v = p[k];return !!v && 'value' in v && typeof v.value === 'boolean';
        })) return refuse();
    return Object.freeze({startMenu:p.startMenu.value as boolean,desktop:p.desktop.value as boolean,
        launch:p.launch.value as boolean});
}
// This is only the original expected source projection: no native current
// ownership or version ordering can be inferred from an object or prior
// digest. Original installationActions (using frozen exact SemVer) is the
// real action admission; require same actual private probe and re-probe in
// actual source, plus native independent current generation and custody.
export function projectOwnedReview(
    probe: Probe, originalRaw: string, token: string, action: 'update'|'repair', consent: boolean,
    actualOld: OwnedSource, bytes: OldBytes, actualCandidate: Manifest,
    choices: Options, nativePriorExpected: PriorExpected,
): OwnedReviewExpected {
    const originalProbe=probe;
    probe=ownData(probe,['root','state','installedVersion','candidateVersion','actions','reviewToken','needsRepair']);
    if (!probe || probe.state !== 'owned' || consent !== true ||
        typeof probe.root !== 'string' || probe.root.length<4 || probe.root.length>240 ||
        !/^[A-Za-z]:\\/.test(probe.root) ||
        path.win32.resolve(probe.root) !== probe.root || token !== probe.reviewToken ||
        !HEX.test(token) || typeof originalRaw !== 'string' ||
        Buffer.byteLength(originalRaw,'utf8')>8192 || sha(originalRaw)!==token ||
        (action!=='update'&&action!=='repair')) refuse();
    const candidateRaw=JSON.stringify(actualCandidate);
    if(typeof candidateRaw!=='string')refuse();
    const candidateSnapshot=parseOriginal<Manifest>(candidateRaw);winManifest(candidateSnapshot);
    const old = descriptorExpected(bytes.validatedDescriptor,bytes.descriptor,actualOld.manifest,
        rawText(bytes.manifest,MAX_DESCRIPTOR));
    const ownerRaw=rawText(bytes.owner,65536),recordRaw=rawText(bytes.record,16384);
    if(ownerRaw!==JSON.stringify(actualOld.owner,null,2)||recordRaw!==JSON.stringify(actualOld.record))refuse();
    const oldOwner=parseOriginal<Owner>(ownerRaw),oldRecord=parseOriginal<RecordSource>(recordRaw);
    if(!oldRecord||!oldOwner)refuse();
    const id=oldRecord.installationId,oldTxn=oldOwner.transactionId;
    if (typeof id!=='string'||!UUID.test(id) || typeof oldTxn !== 'string' || !UUID.test(oldTxn) || oldTxn===id ||
        actualOld.digest!==old.installedManifestSHA256 || oldOwner.schemaVersion!==1 ||
        oldOwner.product!==PRODUCT || oldOwner.installationId!==id ||
        oldOwner.root!==probe.root || !Array.isArray(oldOwner.integrations) ||
        oldOwner.integrations.length<1 || oldOwner.integrations.length>4)refuse();
    selected(oldOwner.options);
    // Exact legacy owner registry record is only a source observation;
    // actual typed registry/public history authority comes from native.
    const registrations=oldOwner.integrations.filter(v=>row(v).kind==='registry');
    if(registrations.length!==1)refuse();
    const registry=registrations[0] as {path?:unknown;values?:{InstallLocation?:unknown;DisplayVersion?:unknown}};
    if(registry.path!=='Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DiagnosticHub-'+id ||
        registry.values?.InstallLocation!==probe.root||registry.values?.DisplayVersion!==old.version)refuse();
    if(oldRecord.schemaVersion!==1||oldRecord.product!==PRODUCT||oldRecord.profile!=='dedicated'||
        oldRecord.manifestSHA256!==old.installedManifestSHA256)refuse();
    const oldRecordSHA256=sha(recordRaw),oldOwnerSHA256=sha(ownerRaw);
    const candidateSHA256=sha(candidateRaw);
    const expectedRaw=JSON.stringify({root:probe.root,digest:old.installedManifestSHA256,id,candidate:candidateSHA256,journal:null});
    const expectedActions=probe.needsRepair?[action]:['launch',action];
    if(originalRaw!==expectedRaw||probe.installedVersion!==old.version||probe.candidateVersion!==candidateSnapshot.version||
        typeof probe.needsRepair!=='boolean'||JSON.stringify(probe.actions)!==JSON.stringify(expectedActions)||
        (action==='update'?old.version===candidateSnapshot.version:old.version!==candidateSnapshot.version))refuse();
    const prior=ownData(nativePriorExpected,['root','installationId','generation','operation','receipt','headSHA256','scopeSHA256','ownerSHA256','manifestSHA256']);
    if(!prior||prior.root!==probe.root||prior.installationId!==id||!Number.isSafeInteger(prior.generation)||
        prior.generation<1||prior.generation>=255||typeof prior.operation!=='string'||!UUID.test(prior.operation)||prior.operation===id||
        prior.operation===oldTxn||![prior.receipt,prior.headSHA256,prior.scopeSHA256].every(v=>typeof v==='string'&&HEX.test(v))||
        prior.ownerSHA256!==oldOwnerSHA256||prior.manifestSHA256!==old.installedManifestSHA256)refuse();
    const detachedPrior=Object.freeze({root:prior.root,installationId:id,generation:prior.generation,
        operation:prior.operation,receipt:prior.receipt,headSHA256:prior.headSHA256,scopeSHA256:prior.scopeSHA256,
        ownerSHA256:oldOwnerSHA256,manifestSHA256:old.installedManifestSHA256});
    const expected=Object.freeze({kind:'owned-expected-only' as const,action,root:probe.root,installationId:id,oldTransactionId:oldTxn,
        old,oldRecordSHA256,oldOwnerSHA256,prior:detachedPrior,originalReviewRaw:originalRaw,reviewToken:token,
        candidateVersion:candidateSnapshot.version,candidateSHA256,choices:selected(choices)});
    originalProbes.set(expected,originalProbe);return expected;
}
// Invoke only with a NEW actual private original re-probe and independently
// re-observed current ownership/source/prior after acquiring native lock.
// This is expected-value equality, not proof of lock or independent custody.
export function recheckOwnedReview(
    before: OwnedReviewExpected, current: Probe, originalRaw: string,
    actualOld: OwnedSource, bytes: OldBytes, actualCandidateNow: Manifest,
    nativePriorExpected: PriorExpected,
): void {
    const original=originalProbes.get(before);
    if(!original||checkedReviews.has(before)||usedReviews.has(before)||refusedReviews.has(before))return refuseReview(before);
    checkedReviews.add(before); // one attempt, even if refused
    try {
        if(current===original)refuse();
        const now=projectOwnedReview(current,originalRaw,before.reviewToken,before.action,true,
            actualOld,bytes,actualCandidateNow,before.choices,nativePriorExpected);
        if(JSON.stringify(now)!==JSON.stringify(before)||refusedReviews.has(before))refuse();
        readyReviews.add(before);
    } catch {return refuseReview(before);}
}
export function projectPreparedOwnedCandidate(
    review: OwnedReviewExpected, actualCandidate: Manifest, actualRawSource: Buffer,
    validatedRawCandidate: Manifest, actualInstalled: Manifest, actualManifestRaw: string,
    actualRecord: RecordSource, actualRecordRaw: Buffer, newOwner: Owner, newOwnerRaw: Buffer,
    actualTransactionId: string,
): PreparedOwnedExpected {
    if(!readyReviews.has(review)||usedReviews.has(review)||refusedReviews.has(review))return refuseReview(review);
    usedReviews.add(review);readyReviews.delete(review); // irrevocably consume readiness
    try {
    const candidate=descriptorExpected(validatedRawCandidate,actualRawSource,actualInstalled,actualManifestRaw);
    const actualCandidateRaw=JSON.stringify(actualCandidate),ownerRaw=rawText(newOwnerRaw,65536);
    if(typeof actualCandidateRaw!=='string'||ownerRaw!==JSON.stringify(newOwner))refuse();
    const ownerSnapshot=parseOriginal<Owner>(ownerRaw);
    if(!ownerSnapshot||review.kind!=='owned-expected-only'||sha(actualCandidateRaw)!==review.candidateSHA256||
        candidate.sourceCandidateSHA256!==review.candidateSHA256||candidate.version!==review.candidateVersion||
        (review.action==='update'&&candidate.installedManifestSHA256===review.old.installedManifestSHA256)||
        typeof actualTransactionId!=='string'||!UUID.test(actualTransactionId)||actualTransactionId===review.oldTransactionId||
        actualTransactionId===review.installationId||actualTransactionId===review.prior.operation||
        ownerSnapshot.transactionId!==actualTransactionId||ownerSnapshot.schemaVersion!==1||ownerSnapshot.product!==PRODUCT||
        ownerSnapshot.root!==review.root||ownerSnapshot.installationId!==review.installationId||
        !Array.isArray(ownerSnapshot.integrations)||ownerSnapshot.integrations.length!==0||
        JSON.stringify(selected(ownerSnapshot.options))!==JSON.stringify(review.choices))refuse();
    const newRecordSHA256=recordExact(actualRecord,actualRecordRaw,review.installationId,candidate.installedManifestSHA256);
    const prepared=Object.freeze({kind:'owned-prepared-expected-only' as const,review,transactionId:actualTransactionId,
        candidate,newRecordSHA256,newOwnerSHA256:sha(ownerRaw)});
    // Any caught nested duplicate prepare/recheck poisoned the real original
    // review, even if all shaped values still match the original source.
    if(refusedReviews.has(review)||!usedReviews.has(review)||readyReviews.has(review))refuse();
    preparedExpected.add(prepared);return prepared;
    } catch {return refuseReview(review);}
}
// Monotone private ORIGINAL expected journal projection. Actual independent
// native raw disk byte/physical readback per phase mandatory. No caller raw
// text establishes that disk, phase, lock or old/new identity actually exists.
export class OwnedJournalProjection {
    #next=0;#state: 'idle'|'active'|'refused'='idle';
    #prepared: PreparedOwnedExpected;
    constructor(prepared: PreparedOwnedExpected){
        if(!preparedExpected.has(prepared))return refuse();
        if(usedPrepared.has(prepared)||refusedPrepared.has(prepared)||refusedReviews.has(prepared.review)){
            refusedPrepared.add(prepared);return refuse();
        }
        usedPrepared.add(prepared);this.#prepared=prepared;
    }
    observe(actualJournal: OriginalJournal, originalRaw: string): OwnedJournalExpected {
        if(this.#state!=='idle'||refusedPrepared.has(this.#prepared)||refusedReviews.has(this.#prepared.review)){
            this.#state='refused';refusedPrepared.add(this.#prepared);return refuse();
        }
        this.#state='active';
        try {
        const p=this.#prepared, r=p.review;
        const phases=['copying','prepared','old-retained','candidate-active'] as const;
        const phase=phases[this.#next];
        if(!phase||p.kind!=='owned-prepared-expected-only')refuse();
        const keys=['schemaVersion','product','transactionId','installationId','root','candidateDigest','candidateVersion','oldDigest','phase'];
        if(phase==='candidate-active')keys.push('candidateActivatedAt');
        const journal=ownData(actualJournal,keys,true),activatedAt=journal.candidateActivatedAt;
        if(journal.phase!==phase||journal.schemaVersion!==1||journal.product!==PRODUCT||
            journal.transactionId!==p.transactionId||journal.installationId!==r.installationId||
            journal.root!==r.root||journal.candidateDigest!==p.candidate.installedManifestSHA256||
            journal.candidateVersion!==p.candidate.version||journal.oldDigest!==r.old.installedManifestSHA256||
            (phase==='candidate-active'?
                typeof activatedAt!=='number'||!Number.isSafeInteger(activatedAt)||activatedAt<=0:
                activatedAt!==undefined))refuse();
        const raw=JSON.stringify({schemaVersion:1,product:PRODUCT,transactionId:p.transactionId,
            installationId:r.installationId,root:r.root,candidateDigest:p.candidate.installedManifestSHA256,
            candidateVersion:p.candidate.version,oldDigest:r.old.installedManifestSHA256,phase,
            ...(phase==='candidate-active'?{candidateActivatedAt:activatedAt}:{})},null,2);
        if(typeof originalRaw!=='string'||Buffer.byteLength(raw,'utf8')>16384||
            originalRaw!==raw||JSON.stringify(actualJournal,null,2)!==raw)refuse();
        const result=Object.freeze({kind:'owned-journal-expected-only' as const,prepared:p,phase,raw,
            rawSHA256:sha(raw),activatedAt:phase==='candidate-active'?activatedAt!:null});
        if(this.#state!=='active'||refusedPrepared.has(p)||refusedReviews.has(r))refuse();
        this.#next++;this.#state='idle';return result;
        } catch(error) {this.#state='refused';refusedPrepared.add(this.#prepared);throw error;}
    }
}
