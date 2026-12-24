// Dormant: no production caller, no filesystem adapter or effect authority.
import { encodeRegistrationIntent, decodeRegistrationIntentBytes } from './windows-registration-intent.mjs';
const SLOT='registration-intent.json';
const retained=new Set();
// Fixed-slot reservations are process-local and terminal until separately
// implemented, independently verified reconciliation. Product restart must
// still prove persistent slot state; this map is not durable authority.
const reserved=new Map();
const MAX=65536;
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const id=x=>typeof x==="string"&&/^[0-9a-f]{32,128}$/.test(x);
const exact=(x,y)=>x&&y&&x.volume===y.volume&&x.file===y.file&&id(x.volume)&&id(x.file);
function snapshotIdentity(x,file=false){
 if(!x)throw refuse();
 const v={volume:x.volume,file:x.file};
 if(!id(v.volume)||!id(v.file))throw refuse();
 if(file){
   v.links=x.links;v.size=x.size;v.regular=x.regular;
   if(v.links!==1||!Number.isSafeInteger(v.size)||v.size<0||v.size>MAX||v.regular!==true)throw refuse();
 }
 return Object.freeze(v);
}
function snapshotLock(x){
 if(!x)throw refuse();
 const v=Object.freeze({directory:snapshotIdentity(x.directory),lock:snapshotIdentity(x.lock),token:x.token});
 if(!lockMatch(v,v))throw refuse();
 return v;
}
const refuse=()=>Error("Registration intent custody unresolved.");
// The adapter is deliberately unimplemented. It must establish a real held
// no-follow directory, exact existing lock descriptor/token and same account,
// with exclusive fresh relative create. A mock acknowledgement confers no authority.
const lockMatch=(a,b)=>a&&b&&exact(a.directory,b.directory)&&exact(a.lock,b.lock)&&
    typeof a.token==="string"&&a.token===b.token&&/^[0-9a-f-]{36}$/.test(a.token)&&
    !exact(a.directory,a.lock)&&a.directory.volume===a.lock.volume&&b.directory.volume===b.lock.volume;
const checked=async(adapter,expected)=>{
    const observed=snapshotLock(await adapter.observeHeldLock());
    if(!lockMatch(expected,observed))throw refuse();
};
async function closeExactly(lease,writer,stage){
    lease.phase=stage;
    if(await writer.close()!==undefined)throw refuse();
}
// Private pure-control seam. Bytes are already admitted canonical bytes in the wrapper.
// No retry or deletion is exposed. A fixed slot blocks even absent journal.
export async function dormantPublishBoundedBytes(adapter,expected,bytes){
    if(!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>MAX)throw refuse();
    const wanted=Uint8Array.from(bytes);
    expected=snapshotLock(expected);
    const key=expected.directory.volume+":"+expected.directory.file+":"+SLOT;
    if(reserved.has(key))throw refuse();
    const lease={phase:"precheck",w:null,r:null,adapter,expected};
    // Before the first await: includes other adapter instances and token changes
    // targeting the same physical directory/slot.
    reserved.set(key,lease);retained.add(lease); // unknown open/close must remain rooted
    try{
        await checked(adapter,expected);
        lease.phase="exclusive-open";
        // Must return new exact physical object, not existing path or reusable handle.
        const w=await adapter.openExclusiveRelative(SLOT);lease.w=w;
        if(!w||w.disposition!=="new")throw refuse();
        const initial=snapshotIdentity(await w.identity(),true);
        if(!initial||!id(initial.volume)||!id(initial.file)||initial.links!==1||initial.size!==0||initial.regular!==true||initial.volume!==expected.directory.volume||exact(initial,expected.directory)||exact(initial,expected.lock))throw refuse();
        lease.phase="write";
        if(await w.write(Uint8Array.from(wanted))!==wanted.length)throw refuse();
        lease.phase="flush";
        if(await w.flush()!==undefined)throw refuse();
        const after=snapshotIdentity(await w.identity(),true);
        if(!exact(initial,after)||after.links!==1||after.regular!==true||after.size!==wanted.length)throw refuse();
        await checked(adapter,expected);
        await closeExactly(lease,w,"writer-close");
        lease.phase="read-open";
        const r=await adapter.openReadRelative(SLOT);lease.r=r;
        if(!r)throw refuse();
        const first=snapshotIdentity(await r.identity(),true);
        if(!exact(after,first)||first.links!==1||first.regular!==true||first.size!==wanted.length)throw refuse();
        lease.phase="readback";
        // Exact byte bound + one-byte sentinel, no pathname read or JSON-only compare.
        const content=await r.readAtMost(wanted.length+1);
        if(!content||content.eof!==true||!(content.bytes instanceof Uint8Array)||!same(content.bytes,wanted))throw refuse();
        const last=snapshotIdentity(await r.identity(),true),named=snapshotIdentity(await adapter.observeNamedRelative(SLOT),true);
        if(!exact(first,last)||!exact(last,named)||last.links!==1||named.links!==1||
           last.regular!==true||named.regular!==true||last.size!==wanted.length||named.size!==wanted.length)throw refuse();
        await checked(adapter,expected);
        await closeExactly(lease,r,"reader-close");
        await checked(adapter,expected);
        const final=snapshotIdentity(await adapter.observeNamedRelative(SLOT),true);
        if(!exact(last,final)||final.links!==1||final.regular!==true||final.size!==wanted.length)throw refuse();
        await checked(adapter,expected);
        lease.phase="retired";retained.delete(lease);reserved.set(key,Object.freeze({phase:"published-awaiting-reconciliation"}));
        return {kind:"published-exact",file:{volume:last.volume,file:last.file},byteLength:wanted.length};
    }catch(error){
        // Never claim abort/absence from an open/write/sync/close failure.
        // Do not close uncertain handle, unlink, retry, run native or release product lock.
        const failedAt=lease.phase;lease.phase="retained";
        const failure=new AggregateError([error],"Registration intent publication held.");
        Object.defineProperty(failure,"custody",{value:Object.freeze({phase:failedAt,retained:true})});
        throw failure;
    }
}
export async function dormantPublishRegistrationIntent(adapter,expected,intent){
    const bytes=Buffer.from(encodeRegistrationIntent(intent),"utf8");
    decodeRegistrationIntentBytes(bytes);
    return dormantPublishBoundedBytes(adapter,expected,bytes);
}
// Inputs are independently observed, not derived from filesystem existence alone.
export function dormantFixedSlotBarrier(observation){
    if(observation==="exact-absent-under-held-lock")return "review-legacy-or-new-intent";
    if(observation==="reconciled-owner-journal-and-exact-slot-retirement")return "review-next-effect";
    return "park";
}
