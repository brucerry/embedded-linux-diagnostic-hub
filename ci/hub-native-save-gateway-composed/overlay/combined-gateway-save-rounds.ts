import assert from 'node:assert/strict';
import {combinedSaveInput} from './combined-gateway-save-input';
const tokenPattern=/^[a-f0-9]{32}$/;
const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Guard for a bounded, diagnostic-only paired warmup; no test coverage promotion. */
export function pairedSaveRounds(first:string,second:string) {
    assert.match(first,tokenPattern);
    assert.match(second,tokenPattern);
    assert.notEqual(first,second,'Each diagnostic round must own a distinct destination');
    const rounds=[Object.freeze({token:first,input:combinedSaveInput(1)}),
                  Object.freeze({token:second,input:combinedSaveInput(2)})];
    const usedCaptures=new Set<string>();
    const receipts=new Map<number,{pid:number,captureId:string}>();
    return {
        rounds:Object.freeze(rounds),
        record(ordinal:number,w:{challenge:string;captureId:string;pid:number;evidence:string}) {
            assert.equal(ordinal,receipts.size+1,'Duplicate or out-of-order Save result');
            const expected=rounds[ordinal-1];
            assert.ok(expected,'Unexpected extra diagnostic round');
            assert.equal(w.challenge,expected.token);
            assert.equal(w.evidence,'native-save-recovery');
            assert.match(w.captureId,idPattern);
            assert.ok(Number.isSafeInteger(w.pid)&&w.pid>1);
            assert.ok(!usedCaptures.has(w.captureId),'Capture reused across rounds');
            if(ordinal===2)assert.equal(w.pid,receipts.get(1)?.pid,'App re-launched during paired diagnostic');
            usedCaptures.add(w.captureId);
            receipts.set(ordinal,{pid:w.pid,captureId:w.captureId});
        },
        assertComplete() {assert.equal(receipts.size,2,'Both Save results are required');},
    };
}
