import assert from 'node:assert/strict';
import type { CaptureReportFormat } from '../../shared/capture-report';
import { observeCandidateNativeCapture } from './memory-product-candidate-capture';

type Live = Readonly<{owner:object; frame:object; host:object; profile:object; router:object}>;
const extensions = {json:'json', csv:'csv', md:'markdown', txt:'text'} as const;
type Extension = keyof typeof extensions;
export function createAggregateReportSettlement(extension: Extension, readLive:()=>Live) {
    assert.ok(Object.hasOwn(extensions,extension));
    const wanted: CaptureReportFormat=extensions[extension];
    let original: Live|undefined, requestId: number|undefined;
    let selected=false,saved=false,retired=false,failed=false,checking=false;
    function live() {
        const current=readLive();
        assert.ok(current.owner && current.frame && current.host && current.profile && current.router);
        if(original) for(const key of ['owner','frame','host','profile','router'] as const)
            assert.equal(current[key],original[key],key);
        return current;
    }
    function idle() {
        const current=live();
        const snapshot=observeCandidateNativeCapture(current.host,current.router);
        assert.ok(snapshot?.services.storeOpen);
        assert.ok(Object.values(snapshot.owners).every(n=>n===0),'Native report owners remain.');
    }
    function perform<T>(work:()=>T):T {
        assert.ok(!failed && !retired && !checking);
        try{return work()}catch(error){failed=true;throw error}
    }
    return Object.freeze({
        admitted(id:number,format:CaptureReportFormat,identity:Live) {
            return perform(()=>{
                assert.equal(requestId,undefined);
                assert.ok(Number.isSafeInteger(id)&&id>0);
                const current=live();
                for(const key of ['owner','frame','host','profile','router'] as const)
                    assert.equal(current[key],identity[key],key);
                assert.equal(format,wanted);
                original=Object.freeze({...current});
                requestId=id;
            });
        },
        destination(format:CaptureReportFormat) {
            return perform(()=>{
                assert.ok(requestId!==undefined && !selected && !saved);
                live();assert.equal(format,wanted);selected=true;
            });
        },
        settled(id:number,identity:Live) {
            return perform(()=>{
                assert.ok(selected&&!saved);
                assert.equal(id,requestId);
                const current=live();
                for(const key of ['owner','frame','host','profile','router'] as const)
                    assert.equal(current[key],identity[key],key);
                idle();saved=true;
            });
        },
        status(){return Object.freeze({invoked:selected,saved,format:wanted,requestId})},
        async finish(checkOutput:()=>Promise<void>) {
            perform(()=>{assert.ok(saved);idle();checking=true});
            try {
                await checkOutput();idle();retired=true;
                return Object.freeze({invoked:true,format:wanted,requestId,diagnostic:true,measuredCoverage:false});
            }catch(error){failed=true;throw error}finally{checking=false}
        },
    });
}
