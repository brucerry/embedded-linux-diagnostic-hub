const owners = ['serial','ssh','console'] as const;
type Panel = typeof owners[number];
interface Ref { current: Set<string> }
const refs=new Map<WeakRef<object>, WeakRef<Ref>>();
export function track(id: object, ref: Ref): void {
 if(typeof id!=='object'||id===null||!(ref.current instanceof Set))throw Error('invalid ref');
 for(const [k,r] of refs)if(!k.deref()&&!r.deref())refs.delete(k);
 for(const [k,r] of refs)if(k.deref()===id){if(r.deref()!==ref)throw Error('identity changed');return;}
 if(refs.size>=256)throw Error('observer bound');
 refs.set(new WeakRef(id),new WeakRef(ref));
}
export function readCapturePanelCounts(): Record<Panel,number> {
 const totals={serial:0,ssh:0,console:0};let pages=0;
 for(const [k,r] of refs){
   const id=k.deref(),ref=r.deref();if(!id&&!ref)continue;
   if(!id||!ref||!(ref.current instanceof Set))throw Error('owner observation incomplete');
   pages++;
   for(const owner of ref.current) {
      if(!owners.some(x=>x===owner))throw Error('unknown capture panel');
      totals[owner as Panel]++;
   }
 }
 if(!pages)throw Error('no page observed');
 return totals;
}
// Exposed only by this isolated test fixture, never the production renderer.
Object.defineProperty(globalThis,'__hubPrivateCapturePanelCounts',{
  value:readCapturePanelCounts,configurable:false,enumerable:false,writable:false
});
