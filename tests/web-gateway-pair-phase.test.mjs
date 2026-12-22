import assert from 'node:assert/strict';
import test from 'node:test';
import { createWebGatewayPairTrace } from '../scripts/lib/web-gateway-pair-phase.mjs';

test('pair trace reports stage and only fixed response classifications once', () => {
    const trace = createWebGatewayPairTrace();
    const privateId = 'SECRET_SESSION_' + 'A'.repeat(17);
    assert.equal(privateId.length, 32);
    trace.mark('browser-session-and-work');
    trace.response('POST', 'http://127.0.0.1:58731/api/fingerprint', 200);
    trace.response('OPTIONS', 'http://127.0.0.1:58731/api/fingerprint', 200);
    trace.response('POST', 'http://127.0.0.1:58731/api/sessions', 403);
    trace.response('POST', 'http://127.0.0.1:58731/api/sessions/' + privateId + '/clock', 200);
    trace.response('POST', 'http://127.0.0.1:58731/api/sessions/' + privateId + '/clock', 404);
    trace.response('POST', 'http://127.0.0.1:58732/api/sessions/' + privateId + '/snapshot', 200);
    trace.response('DELETE', 'http://token@127.0.0.1:58731/api/sessions/' + privateId, 200);
    assert.throws(() => trace.mark('UNTRUSTED'));
    const line = trace.failureLine();
    assert.equal(line, 'WEB_GATEWAY_PAIR_FAILURE_PHASE=browser-session-and-work FINGERPRINT=ok200 SESSION=other-http SNAPSHOT=none CLOCK=multiple DISCONNECT=none');
    assert.ok(!line.includes(privateId) && !line.includes('127.0.0.1'));
    assert.equal(trace.failureLine(), null);
});
