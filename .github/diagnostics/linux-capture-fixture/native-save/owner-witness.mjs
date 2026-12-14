import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {setTimeout as pause} from 'node:timers/promises';

export async function requireExportJoined(snapshot, {timeoutMs=10000, signal}={}) {
  assert(typeof snapshot==='function' && Number.isSafeInteger(timeoutMs) && timeoutMs>0 && timeoutMs<=20000);
  const then=performance.now();
  let n=0;
  while(true) {
    signal?.throwIfAborted();
    const remaining=timeoutMs-(performance.now()-then);
    if(remaining<=0)throw Error('Native export did not join before its deadline');
    const stop=new AbortController();
    const deadline=pause(Math.ceil(remaining),undefined,{
      signal:signal?AbortSignal.any([signal,stop.signal]):stop.signal
    }).then(()=>{throw Error('Native export did not join before its deadline')});
    let v;
    try{ v=await Promise.race([Promise.resolve().then(snapshot),deadline]); }
    finally{ stop.abort(); }
    signal?.throwIfAborted();
    if(performance.now()-then>=timeoutMs)throw Error('Native export did not join before its deadline');
    const {capture}=v ?? {};
    const owners=capture?.owners;
    if(!Number.isSafeInteger(owners?.export) || owners.export<0)
      throw Error('Missing or invalid native export owner observation');
    n++;
    if(owners.export===0)return {exportOwners:0,samples:n};
    await pause(20,undefined,{signal});
  }
}
