import assert from 'node:assert/strict';
import { observeHostStreams } from './memory-product-host-ownership';
const keys=['connected','connections','collecting','pendingOperations','independentExecution',
    'consoleActor','console','streams','terminal','terminals','execSlots','clockRead','cancelledCommandCache'];
function object(value:unknown,expected:string[]){
    assert.ok(value&&typeof value==='object'&&!Array.isArray(value));
    const r=value as Record<string,unknown>;
    assert.deepEqual(Object.keys(r).sort(),[...expected].sort());
    return r;
}
/** Candidate-source diagnostic; does not certify network closure or source admission. */
export function assertCandidateSshRetired(snapshot:unknown, hasResources:unknown, collecting:unknown) {
    const row=object(snapshot,keys);
    assert.equal(hasResources,false);
    assert.equal(collecting,false);
    assert.equal(row.connected,false);
    assert.equal(row.collecting,false);
    for(const key of ['connections','terminals'])
        assert.deepEqual(row[key],[],key);
    for(const key of ['pendingOperations','independentExecution','consoleActor','clockRead'])
        assert.equal(row[key],0,key);
    for(const key of ['console','terminal'])assert.equal(row[key],null,key);
    const slots=object(row.execSlots,['active','queued']);
    assert.equal(slots.active,0);assert.equal(slots.queued,0);
    const streams=observeHostStreams(row.streams);
    assert.ok(Object.values(streams).every(n=>n===0),'Native SSH stream owners remain.');
    assert.ok(typeof row.cancelledCommandCache==='number'&&Number.isSafeInteger(row.cancelledCommandCache)&&row.cancelledCommandCache>=0);
    return {scope:'candidate native SSH owner inventory',retired:true,measuredCoverage:false} as const;
}
