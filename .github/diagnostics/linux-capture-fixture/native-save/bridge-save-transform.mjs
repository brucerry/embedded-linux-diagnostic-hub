import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {observeOpening} from './opening-contract.mjs';
const needle="    app.on('window-all-closed', () => app.quit());";
const exact='00e61d84ff7364a40f9d7c598736f0c3f4820d0b821354d5c4ed1e05d912ba30';
export const saveDiagnosticBody=`    const __hubReadQuitSaveState=__hubConnectSaveQuit({
        app, readState:__hubReadSaveState, observe:__hubObserveSaveIngress,
        nonce:process.env.HUB_DIAGNOSTIC_SAVE_NONCE,
        getters:{getRouter:()=>nativeExportRouter,getCapturePromise:()=>captureHostPromise,getQuitPhase:()=>quit.phase},
    });
    Object.defineProperty(globalThis,'__hubTestReadNativeSaveState',{
        configurable:true, value:__hubReadQuitSaveState,
    });`;
export function instrumentExactSaveMain(source) {
  assert.equal(createHash('sha256').update(source).digest('hex'),exact);
  assert.equal(source.split(needle).length,2);
  const wrapped=observeOpening(source);
  return "import {readSaveState as __hubReadSaveState} from '../tests/fixtures/native-save/bridge-save-state.mjs';\n"+
   "import {observeExportIngress as __hubObserveSaveIngress} from '../tests/fixtures/native-save/observe-export-ingress.mjs';\n"+
   "import {createNativeCaptureOpening as __hubCreateNativeOpening} from '../tests/fixtures/memory-product-native-main-state';\n"+
   'const __memoryCaptureOpening=__hubCreateNativeOpening();\n'+
   "import {connectSaveQuitPort as __hubConnectSaveQuit} from '../tests/fixtures/native-save/native-save-quit-port.mjs';\n"+
   wrapped.replace(needle,saveDiagnosticBody+'\n'+needle);
}
