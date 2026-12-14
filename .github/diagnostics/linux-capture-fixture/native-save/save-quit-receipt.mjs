import assert from 'node:assert/strict';

// Read-only identity tracking across the running observation and synchronous will-quit.
export function createSaveQuitWitness({observe}) {
  assert.equal(typeof observe,'function');
  let bound, sawActive=false;
  return {
    bind({promise,host,router,state}){
      assert.equal(typeof promise?.then,'function');
      assert(host && router && typeof state?.exportOwners==='number');
      if(bound && (bound.promise!==promise || bound.router!==router || bound.host!==host))
        throw Error('Native Save identity changed after observation');
      bound={promise,host,router};
      if(state.ingressStatus==='active' && state.ownedStatus==='active' && state.exportOwners>0)
        sawActive=true;
    },
    readAtWillQuit({phase,promise,router}){
      assert.equal(phase,'ready','Native app not ready to quit');
      assert(sawActive && bound,'No active native Save witnessed');
      assert(promise===bound.promise && router===bound.router,'Native Save identity changed before quit');
      const state=observe(router,bound.host);
      assert.deepEqual([state.hostObserved,state.joined,state.exportOwners,state.ingressStatus,state.ownedStatus],
                       [true,true,0,'idle','idle']);
      return Object.freeze({source:'native-will-quit',sawActive,hostObserved:true,joined:true,exportOwners:0,memoryQualified:false});
    }
  };
}
