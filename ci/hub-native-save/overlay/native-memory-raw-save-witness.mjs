import path from 'node:path';
import {saveTargets} from './native-memory-port-plan.mjs';
const stageName=/^\.diagnostic-hub-export-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.tmp$/;
const ticks=/^[1-9][0-9]{0,19}$/;

export function beginRawSaveWitness(root,binding,target=globalThis) {
    const destination=saveTargets(root,binding.challenge).fail;
    if(binding.pid!==process.pid||typeof binding.startTicks!=='string'||!ticks.test(binding.startTicks)||
       Object.hasOwn(target,'__memoryNativeSaveErrno'))
        throw Error('native raw witness not owned');
    const open=process.hrtime.bigint();
    let record=null,ambiguous=false,closed=false;
    const callback=(r)=>{
        if(closed||!r||r.pid!==binding.pid||r.destination!==destination||typeof r.temporary!=='string'||
           path.dirname(r.temporary)!==path.dirname(destination)||!stageName.test(path.basename(r.temporary))||
           r.code!=='ENOSPC'||r.syscall!=='write'||typeof r.tick!=='string'||!ticks.test(r.tick)||
           BigInt(r.tick)<open||BigInt(r.tick)>process.hrtime.bigint())return;
        if(record)ambiguous=true;
        record=Object.freeze({challenge:binding.challenge,pid:binding.pid,startTicks:binding.startTicks,
            errno:'ENOSPC',tick:r.tick,source:'actual-process-error-observer',kernelTraceVerified:false});
    };
    Object.defineProperty(target,'__memoryNativeSaveErrno',{value:callback,configurable:true});
    return Object.freeze({
        finish() {
            if(closed||target.__memoryNativeSaveErrno!==callback)
                throw Error('raw witness no longer owned');
            closed=true;delete target.__memoryNativeSaveErrno;
            if(!record||ambiguous)throw Error('expected one bound raw Save error');
            return record;
        },
        dispose() {
            if(target.__memoryNativeSaveErrno===callback)delete target.__memoryNativeSaveErrno;
            record=null;closed=true;
        },
    });
}
