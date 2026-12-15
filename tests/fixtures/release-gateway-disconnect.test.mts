import test from 'node:test';
import assert from 'node:assert/strict';
import { observeReleaseGatewayDisconnect as observe } from './memory-product-release-gateway-disconnect';
const idle = { sessionId: '', pendingDisconnect: undefined, failedDisconnectId: '' };
test('gateway retirement does not confuse pending, failed or attached with joined', () => {
    assert.deepEqual(observe(idle), { pendingDisconnect: 0, failedDisconnect: 0, joined: true });
    assert.equal(observe({...idle, sessionId:'still-bound'}).joined, false);
    const held = { ...idle, pendingDisconnect:{ id: 'prior', attempt:undefined, task:new Promise(()=>{}) } };
    assert.deepEqual(observe(held), { pendingDisconnect:1, failedDisconnect:0, joined:false });
    assert.deepEqual(observe({...idle, failedDisconnectId:'prior'}), { pendingDisconnect:0, failedDisconnect:1, joined:false });
    assert.throws(() => observe({sessionId:'',failedDisconnectId:''}), /unavailable/);
    assert.throws(() => observe({...idle,pendingDisconnect:{id:'',task:Promise.resolve()}}), /malformed/);
});
