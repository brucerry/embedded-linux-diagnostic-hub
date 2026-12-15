import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {verifyProductHostSources} from './memory-product-host-source';
import {observeProductHost, verifyProductHostObservation, assertHostStreamsRetired} from './memory-product-host-ownership';
const root=fileURLToPath(new URL('../../',import.meta.url));
const profile='release-1eacd58' as const;
test('gateway source custody includes retiring sessions outside the active map', async()=>{
    const binding=await verifyProductHostSources(root,'gateway',undefined,profile);
    const streams={currentStates:0,retiringStates:1,producers:1,readers:0,pendingAcks:0,pendingDataBytes:0,shutdownWaiters:0};
    const held={ ownedSessions:1, retiringSessions:1, sessions:0, sessionOwners:[], allSessionOwners:[{streams}] };
    const pending=observeProductHost(held,binding,'gateway',profile);
    assert.equal(pending.custody,'pending');
    assert.equal(pending.owners.producers,1);
    assert.throws(()=>assertHostStreamsRetired(pending,profile),/unconfirmed/);
    assert.throws(()=>observeProductHost({...held,ownedSessions:0},binding,'gateway',profile),/inventory/);
    assert.throws(()=>observeProductHost({...held,retiringSessions:2},binding,'gateway',profile),/inventories/);
    const done={ ownedSessions:0, retiringSessions:0, sessions:0, sessionOwners:[], allSessionOwners:[] };
    assert.throws(()=>verifyProductHostObservation(pending,done,'gateway',profile),/disagreement/);
    assert.doesNotThrow(()=>assertHostStreamsRetired(observeProductHost(done,binding,'gateway',profile),profile));
    await assert.rejects(verifyProductHostSources(root,'gateway',async name=>
        (await readFile(name,'utf8'))+(name.endsWith('gateway/server.ts')?'\n':''),profile),/gateway\/server/);
});
