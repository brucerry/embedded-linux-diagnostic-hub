import { createHash } from 'node:crypto';
// Dormant source-only contract. No filesystem/registry/launch operations.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DIGEST=/^[0-9a-f]{64}$/;
const SID=/^S-1-5-21-(?:[1-9][0-9]{0,9}-){3}[1-9][0-9]{0,9}$/;
const OWN=["DisplayIcon","DisplayName","DisplayVersion","InstallLocation","NoModify","NoRepair","Publisher","UninstallString"];
const keys=(v,k)=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const fail=()=>{throw Error("Registration intent refused.")};
const text=(v,n)=>typeof v==="string"&&v.length>0&&v.length<=n&&!/[\x00-\x1f\x7f]/.test(v)&&!/[\uD800-\uDFFF]/u.test(v);
const root=(v)=>text(v,240)&&/^[A-Za-z]:\\[^\\]+(?:\\[^\\]+)*$/.test(v)&&v.slice(3).split("\\").every(p=>p!=="."&&p!==".."&&!/[. ]$/.test(p)&&!/[<>:"/|?*]/.test(p));
const head=(v)=>{if(v===null)return null;if(!keys(v,["generation","operation","receipt"])||!Number.isSafeInteger(v.generation)||v.generation<1||typeof v.operation!=="string"||!UUID.test(v.operation)||typeof v.receipt!=="string"||!DIGEST.test(v.receipt))fail();return {generation:v.generation,operation:v.operation,receipt:v.receipt}};
const image=(v,r)=>{
 if(v===null)return null;
 if(!Array.isArray(v)||v.length!==8)fail();
 const out=[];
 for(let i=0;i<OWN.length;i++){const row=v[i];if(!Array.isArray(row)||row.length!==3||row[0]!==OWN[i]||row[1]!=="REG_SZ"||!text(row[2],4096))fail();out.push([...row]);}
 if(out[3][2]!==r)fail();return out;
};
export function normalizeRegistrationIntent(v){
 if(!keys(v,["schemaVersion","account","installation","transaction","operation","root","view","action","prior","nextGeneration","pre","post","payload","inverseOf"])||v.schemaVersion!==1||
 typeof v.account!=="string"||!SID.test(v.account)||!v.account.slice(9).split("-").every(x=>Number(x)<=4294967295)||
 ![v.installation,v.transaction,v.operation].every(x=>typeof x==="string"&&UUID.test(x))||
 new Set([v.installation,v.transaction,v.operation]).size!==3||!root(v.root)||v.view!==64||
 !["fresh","repair","remove","inverse"].includes(v.action)||typeof v.payload!=="string"||!DIGEST.test(v.payload))fail();
 const prior=head(v.prior),pre=image(v.pre,v.root),post=image(v.post,v.root);
 if(!Number.isSafeInteger(v.nextGeneration)||v.nextGeneration!==(prior?.generation??0)+1||prior?.operation===v.operation)fail();
 if(v.action==="fresh"?(prior!==null||pre!==null||post===null):
   prior===null||(v.action==="repair"&&(pre===null||post===null))||(v.action==="remove"&&(pre===null||post!==null))||
   (v.action==="inverse"&&((pre===null&&post===null)||v.inverseOf!==prior.operation)))fail();
 if(v.action!=="inverse"&&v.inverseOf!==null)fail();
 return {schemaVersion:1,account:v.account,installation:v.installation,transaction:v.transaction,operation:v.operation,root:v.root,view:64,action:v.action,prior,nextGeneration:v.nextGeneration,pre,post,payload:v.payload,inverseOf:v.inverseOf};
}
const MAX_BYTES=65536;
// Exact UTF-8 encoded length of ECMAScript string (isolated surrogate is
// counted as replacement; normalization separately rejects invalid scalars).
const utf8Bytes=s=>{let n=0;for(const ch of s){const cp=ch.codePointAt(0);n+=cp<=0x7f?1:cp<=0x7ff?2:cp<=0xffff?3:4;if(n>MAX_BYTES)return n;}return n;};
const boundedRaw=s=>{if(typeof s!=="string"||s.length>MAX_BYTES||utf8Bytes(s)>MAX_BYTES)fail();return s;};
export function encodeRegistrationIntent(v){return boundedRaw(JSON.stringify(normalizeRegistrationIntent(v)))}
export function decodeRegistrationIntent(raw){
 boundedRaw(raw);
 const v=normalizeRegistrationIntent(JSON.parse(raw));
 if(encodeRegistrationIntent(v)!==raw)fail(); // no duplicate keys, alternate escapes, whitespace or ordering
 return v;
}
// Called only on exact independently observed, locked state; does not infer custody.
export function dormantRegistrationBarrier(status){
 if(status==="known-no-registration-intent")return "legacy-path-review-only";
 if(status==="reconciled-owner-and-journal")return "review-next-effect";
 return "park"; // pending, unknown, malformed, orphan, unresolved, or missing proof
}

export function digestRegistrationIntent(value){
    const bytes=Buffer.from(encodeRegistrationIntent(value),'utf8');
    if(bytes.length>MAX_BYTES)fail();
    return createHash('sha256').update(bytes).digest('hex');
}
export function decodeRegistrationIntentBytes(bytes){
    if(!Buffer.isBuffer(bytes)||bytes.length>MAX_BYTES)fail();
    const value=decodeRegistrationIntent(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));
    if(!Buffer.from(encodeRegistrationIntent(value),'utf8').equals(bytes))fail();
    return value;
}
