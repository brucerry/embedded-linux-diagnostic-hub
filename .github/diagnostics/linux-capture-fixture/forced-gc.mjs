import assert from 'node:assert/strict';
export function createForcedSampler({app,page,identity,sample}) {
  let ordinal=0, busy=false;
  return async function collect() {
    assert(!busy,'concurrent forced GC sample');busy=true;
    try {
      const before=await identity();
      assert(Number.isSafeInteger(before.mainPid)&&Number.isSafeInteger(before.rendererPid)&&before.mainPid>1&&before.rendererPid>1&&before.mainPid!==before.rendererPid);
      assert(before.mainStart&&before.rendererStart);
      const session=await page.context().newCDPSession(page);
      try {
        const mainPid=await app.evaluate(()=>{
          if(typeof globalThis.gc!=='function')throw Error('Main GC unavailable');
          globalThis.gc();
          return process.pid;
        });
        assert.equal(mainPid,before.mainPid);
        await session.send('HeapProfiler.collectGarbage');
        assert.deepEqual(await identity(),before,'sample crossed a process lifetime');
        const usage=await sample(before);
        assert(usage?.main&&usage?.renderer,'missing paired memory sample');
        assert.deepEqual(await identity(),before,'process changed while sampling');
        return Object.freeze({mode:'forced',ordinal:++ordinal,mainGc:true,rendererGc:true,usage});
      }finally{await session.detach();}
    }finally{busy=false;}
  };
}
