import assert from 'node:assert/strict';
import path from 'node:path';

export function makeOwnedNativeMainActions(application, { faultRoot, challenge, bytes, pid, ticks, deadlineMs = 10000 }) {
    assert.ok(path.isAbsolute(faultRoot) && path.normalize(faultRoot)===faultRoot);
    assert.match(challenge,/^[0-9a-f]{32}$/);
    assert.equal(path.basename(faultRoot),challenge);
    assert.equal(path.basename(path.dirname(faultRoot)),'save-fault');
    assert.ok(Number.isSafeInteger(bytes)&&bytes>=262144&&bytes<=1048576);
    assert.ok(Number.isSafeInteger(pid)&&pid>1 && application.process().pid===pid);
    assert.match(ticks,/^[1-9][0-9]{0,19}$/);
    assert.ok(Number.isSafeInteger(deadlineMs)&&deadlineMs>=1&&deadlineMs<=10000);
    let phase=null, step=0, poisoned=false;
    const count=async()=>await application.evaluate(()=>{
        const p=globalThis.__memoryNativeQualification;
        return p?.snapshot()?.capture?.owners?.export;
    });
    return Object.freeze({
        async arm(request) {
            assert.ok(!poisoned && phase===null);
            const expected=step===0?'fail':step===1?'retry':null;
            assert.ok(expected);
            assert.deepEqual(request,{phase:expected,challenge,round:challenge,bytes});
            try {
                assert.equal(await count(),0);
                await application.evaluate((_electron,r)=>{
                    const p=globalThis.__memoryNativeQualification;
                    if(typeof p?.prepareFailedSave!=='function')throw Error('Native Save test hook unavailable');
                    return p.prepareFailedSave(r.challenge,r.phase,r.round,r.bytes);
                },request);
                phase=request.phase;
            } catch(e){ poisoned=true; throw e; }
        },
        async joinExportOwners(){
            const until=performance.now()+deadlineMs;
            for(;;) {
                const n=await count();
                assert.ok(Number.isSafeInteger(n)&&n>=0,'invalid native capture owner observation');
                if(n===0)return 0;
                if(performance.now()>=until)throw Error('native Save owners did not retire');
                await new Promise(resolve=>setTimeout(resolve,20));
            }
        },
        async finish(){
            assert.ok(phase && !poisoned);
            try{
                assert.equal(await count(),0);
                const row=await application.evaluate(()=>{
                    const p=globalThis.__memoryNativeQualification;
                    if (typeof p?.finishFailedSave!=='function')throw Error('Native Save completion hook unavailable');
                    return p.finishFailedSave();
                });
                assert.equal(row?.invoked,true);
                assert.equal(row.file,path.join(faultRoot,phase==='fail'?'full':'retry','export-'+challenge+'.txt'));
                if(phase==='fail'){
                    assert.equal(row.raw?.challenge,challenge);
                    assert.equal(row.raw?.pid,pid);
                    assert.equal(row.raw?.startTicks,ticks);
                    assert.equal(row.raw?.errno,'ENOSPC');
                }else assert.equal(row.raw,null);
                const result={invoked:true,token:challenge,phase,rawErrno:row.raw?.errno??null};
                phase=null; ++step;
                return result;
            }catch(e){ poisoned=true;throw e; }
        },
    });
}
