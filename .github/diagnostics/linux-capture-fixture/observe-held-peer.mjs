import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
export function observeHeldPeer(operation, clock=()=>performance.now()) {
 assert.match(operation,/^[a-zA-Z0-9_-]{1,80}$/);
 const events=new EventEmitter();
 let stream,held,closed,closing=false;
 const receipt=detail=>Object.freeze({operation,owned:true,...detail});
 const wait=(name,snapshot,timeoutMs)=>{
  assert(Number.isSafeInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=30000);
  return snapshot() ? Promise.resolve(snapshot()) : once(events,name,{signal:AbortSignal.timeout(timeoutMs)}).then(([result])=>result);
 };
 return Object.freeze({
  begin(assigned,peer){
   assert.equal(operation,assigned); assert(!stream&&!closing);
   assert(typeof peer.once==='function'&&typeof peer.write==='function');
   stream=peer; peer.once('close',()=>{
    closed=receipt({closedAt:clock(),peerInitiatedClose:closing});
    events.emit('closed',closed);
   });
  },
  async writeOnce(payload){
   assert(stream&&!held&&!closed&&!closing);
   assert(Buffer.isBuffer(payload)&&payload.length>0&&payload.length<=65536);
   await new Promise((ok,fail)=>stream.write(payload,error=>error?fail(error):ok()));
   assert(!closed&&!closing);
   held=receipt({bytesObserved:payload.length,peerInitiatedClose:false});
   events.emit('held',held);
  },
  markFixtureClosing(){closing=true;},
  waitUntilHeld(assigned,{timeoutMs}){assert.equal(assigned,operation);return wait('held',()=>held,timeoutMs);},
  waitUntilClosed(assigned,{timeoutMs}){assert.equal(assigned,operation);return wait('closed',()=>closed,timeoutMs);},
 });
}
