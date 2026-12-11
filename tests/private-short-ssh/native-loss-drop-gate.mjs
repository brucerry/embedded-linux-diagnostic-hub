import assert from 'node:assert/strict';

export function verifyNativeDropGate(witness, target, {command, channel, after}) {
    assert.ok(typeof command === 'string' && command === 'hub-fixture-saved-prefix-loss');
    assert.ok(Number.isSafeInteger(channel) && channel > 0);
    assert.ok(Number.isSafeInteger(after) && after >= 0);
    assert.deepEqual(witness, {acknowledgments:2,stdout:64,stderr:32,
        invalid:false,done:false,prefixAcknowledged:true});
    assert.equal(target.owners.outputGates,1);
    assert.equal(target.owners.pumps,1);
    const events=target.events.filter(e=>e.sequence>after && e.command===command);
    for (const type of ['exec-command','program-start']) {
        const matching=events.filter(e=>e.type===type);
        assert.equal(matching.length,1);
        assert.equal(matching[0].channel,channel);
    }
    assert.equal(events.filter(e=>e.type==='program-complete').length,0);
    return Object.freeze({acknowledgments:2,stdout:64,stderr:32,beforeDrop:true});
}
