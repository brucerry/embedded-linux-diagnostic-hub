import assert from 'node:assert/strict';
import path from 'node:path';
import {writeFileSync} from 'node:fs';
import {createSaveQuitWitness} from './save-quit-receipt.mjs';

// Only for the instrumented diagnostic main process, never built into a release.
export function connectSaveQuitPort({app,readState,getters,observe,nonce,pid=process.pid}) {
  assert(typeof app?.once==='function' && /^[a-f0-9]{32}$/.test(nonce));
  const witness=createSaveQuitWitness({observe});
  app.once('will-quit',()=>{
    try {
      const receipt=witness.readAtWillQuit({
        phase:getters.getQuitPhase(),promise:getters.getCapturePromise(),router:getters.getRouter()
      });
      const profile=app.getPath('userData');
      assert(path.isAbsolute(profile) && path.basename(profile)==='profile','Unexpected diagnostic profile');
      writeFileSync(path.join(profile,'native-save-quit-'+nonce+'.json'),
        JSON.stringify({nonce,pid,candidate:'1eacd58f9ac005b3ea4e6979acaca70b5dba3cda',receipt}),{flag:'wx',mode:0o600});
    } catch {
      // Absence of a receipt is failure for the diagnostic runner, not permission to alter app shutdown.
    }
  });
  return ()=>readState({
    getRouter:getters.getRouter,getCapturePromise:getters.getCapturePromise,
    observe(router,host){
      const state=observe(router,host);
      if(host!==null && state.ingressStatus==='active' && state.ownedStatus==='active')
        witness.bind({router,host,promise:getters.getCapturePromise(),state});
      return state;
    },
  });
}
