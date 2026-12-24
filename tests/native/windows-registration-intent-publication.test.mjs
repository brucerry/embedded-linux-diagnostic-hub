import { dormantPublishBoundedBytes, dormantFixedSlotBarrier } from '../../electron/windows-registration-intent-publication.mjs';
const hex=x=>x.repeat(32);
const lock={directory:{volume:hex("a"),file:hex("b")},lock:{volume:hex("a"),file:hex("c")},token:"12345678-1234-4abc-8abc-123456789012"};
const data=Uint8Array.from([1,2,3]);
const good=(size)=>({volume:hex("a"),file:hex("d"),links:1,size,regular:true});
function fixture(fault,scope=lock){
 const lock=scope;
 let calls=[],size=0,nLock=0,nNamed=0;const mutable=good(0);
 const log=x=>calls.push(x);
 const w={disposition:fault==="exists"?"existing":"new",
   async identity(){log("w-id");return fault==="mutable-id"?mutable:fault==="writer-alias"?{...good(size),file:lock.lock.file}:fault==="w-changed"&&size?{...good(size),file:hex("e")}:good(size)},
   async write(a){log("write");if(fault==="write-throw")throw Error();size=a.length;if(fault==="mutable-id"){mutable.file=hex("e");mutable.size=size;}return fault==="short-write"?size-1:size},
   async flush(){log("flush");if(fault==="flush")throw Error()},
   async close(){log("w-close");if(fault==="w-close")throw Error()}};
 const r={async identity(){log("r-id");return fault==="read-alias"?{...good(size),file:hex("e")}:good(size)},
   async readAtMost(n){log("read");return {bytes:fault==="wrong-bytes"?Uint8Array.from([1,2,4]):fault==="extra-byte"?Uint8Array.from([1,2,3,4]):data,eof:fault!=="no-eof"}},
   async close(){log("r-close");if(fault==="r-close")throw Error()}};
 return {calls,a:{async observeHeldLock(){log("lock");nLock++;if(fault==="lock-before"||fault==="lock-after-writer"&&nLock===3||fault==="lock-final"&&nLock===4||fault==="lock-after-final-named"&&nLock===5)return {...lock,token:"other"};return lock},
   async openExclusiveRelative(n){log("open:"+n);if(fault==="open-throw")throw Error();return w},
   async openReadRelative(n){log("read-open:"+n);if(fault==="read-open")throw Error();return r},
   async observeNamedRelative(n){log("named:"+n);nNamed++;return fault==="named-alias"||fault==="named-final"&&nNamed===2?{...good(size),file:hex("e")}:fault==="named-link"?{...good(size),links:2}:good(size)}}};
}
let n=0;const check=x=>{if(!x)throw Error("control");n++};
let f=fixture("none");let result=await dormantPublishBoundedBytes(f.a,lock,data);
check(result.kind==="published-exact");check(result.byteLength===3);check(f.calls.filter(x=>x==="w-close").length===1&&f.calls.filter(x=>x==="r-close").length===1);
check(f.calls.join("|")==="lock|open:registration-intent.json|w-id|write|flush|w-id|lock|w-close|read-open:registration-intent.json|r-id|read|r-id|named:registration-intent.json|lock|r-close|lock|named:registration-intent.json|lock");
let sequence=10;const unique=()=>({...lock,directory:{...lock.directory,file:(sequence++).toString(16).padStart(32,"0")}});
for(const fault of ["mutable-id","lock-before","open-throw","exists","writer-alias","write-throw","short-write","flush","w-changed","w-close","read-open","read-alias","wrong-bytes","extra-byte","no-eof","named-alias","named-link","lock-after-writer","r-close","lock-final","named-final","lock-after-final-named"]){
 const scope=unique();f=fixture(fault,scope);let e=null;try{await dormantPublishBoundedBytes(f.a,scope,data)}catch(x){e=x}
 check(e?.custody?.retained===true);
 check(f.calls.filter(x=>x.startsWith("open:")).length<=1&&f.calls.filter(x=>x.startsWith("read-open:")).length<=1);
 if(["lock-before","open-throw","exists","writer-alias"].includes(fault))check(!f.calls.includes("write"));
 if(["w-close","flush","short-write"].includes(fault))check(!f.calls.some(x=>x.startsWith("read-open:")));
}
for(const observation of ["pending","unknown","malformed","orphan","exact-present",null,undefined])check(dormantFixedSlotBarrier(observation)==="park");
check(dormantFixedSlotBarrier("exact-absent-under-held-lock")==="review-legacy-or-new-intent");
check(dormantFixedSlotBarrier("reconciled-owner-journal-and-exact-slot-retirement")==="review-next-effect");
// Same slot already published, failed precheck retained, replacement adapter/token,
// and concurrent calls cannot open a second writer. Use unique physical directories.
let dup=fixture("none");let refused=false;try{await dormantPublishBoundedBytes(dup.a,lock,data)}catch{refused=true}check(refused&&dup.calls.length===0);
const failed=unique();let first=fixture("lock-before",failed);try{await dormantPublishBoundedBytes(first.a,failed,data)}catch{}
const firstCount=first.calls.length;let retry=false;try{await dormantPublishBoundedBytes(first.a,failed,data)}catch{retry=true}check(retry&&first.calls.length===firstCount);
const newToken={...lock,token:"87654321-1234-4abc-8abc-123456789012"};let replacement=fixture("none",newToken);let blocked=false;try{await dormantPublishBoundedBytes(replacement.a,newToken,data)}catch{blocked=true}check(blocked&&replacement.calls.length===0);
const wrongVolume=unique();wrongVolume.lock={...wrongVolume.lock,volume:hex("f")};let mismatch=fixture("none",wrongVolume);let reject=false;try{await dormantPublishBoundedBytes(mismatch.a,wrongVolume,data)}catch{reject=true}check(reject&&mismatch.calls.length===0);
for(const scope of [failed,{...failed,token:"87654321-1234-4abc-8abc-123456789012"}]){
 let next=fixture("none",scope);let denied=false;try{await dormantPublishBoundedBytes(next.a,scope,data)}catch{denied=true}check(denied&&next.calls.length===0);
}
const concurrent=unique();let active=fixture("none",concurrent),other=fixture("none",concurrent);
let release;const gate=new Promise(resolve=>release=resolve),orig=active.a.observeHeldLock;
active.a.observeHeldLock=async()=>{await gate;return orig()};
const pending=dormantPublishBoundedBytes(active.a,concurrent,data);
let conflict=false;try{await dormantPublishBoundedBytes(other.a,concurrent,data)}catch{conflict=true}
check(conflict&&other.calls.length===0);release();check((await pending).kind==="published-exact");
console.log(n+' controls');
