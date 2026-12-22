import assert from 'node:assert/strict';
import test from 'node:test';
import { shippingSshMemory } from './fixtures/shipping-gateway-ssh-memory.ts';
import { createWebGatewayPairTrace } from '../scripts/lib/web-gateway-pair-phase.mjs';

test('pair trace reports stage and only fixed response classifications once', () => {
    const trace = createWebGatewayPairTrace();
    assert.throws(() => trace.setGateway('http://127.0.0.1:58731'));
    trace.setGateway('https://127.0.0.1:58731');
    const privateId = 'SECRET_SESSION_' + 'A'.repeat(17);
    assert.equal(privateId.length, 32);
    trace.mark('browser-session-and-work');
    trace.response('POST', 'https://127.0.0.1:58731/api/fingerprint', 200);
    trace.response('OPTIONS', 'https://127.0.0.1:58731/api/fingerprint', 200);
    trace.response('POST', 'https://127.0.0.1:58731/api/sessions', 403);
    trace.response('POST', 'https://127.0.0.1:58731/api/sessions/' + privateId + '/clock', 200);
    trace.response('POST', 'https://127.0.0.1:58731/api/sessions/' + privateId + '/clock', 404);
    trace.response('POST', 'https://127.0.0.1:58732/api/sessions/' + privateId + '/snapshot', 200);
    trace.response('DELETE', 'https://token@127.0.0.1:58731/api/sessions/' + privateId, 200);
    assert.throws(() => trace.mark('UNTRUSTED'));
    trace.fingerprintRequest('POST', 'https://127.0.0.1:58731/api/fingerprint');
    trace.fingerprintRequest('POST', 'https://127.0.0.1:58731/api/fingerprint', true);
    trace.peerFailure('FIXTURE_DISCOVERY_RESET_UNPAIRED');
    const line = trace.failureLine();
    assert.equal(
        line,
        'WEB_GATEWAY_PAIR_FAILURE_PHASE=browser-session-and-work FINGERPRINT=ok200 SESSION=other-http SNAPSHOT=none CLOCK=multiple DISCONNECT=none FINGERPRINT_REQUEST=observed FINGERPRINT_REQUEST_FAILED=observed PEER_FAILURE=unpaired-reset',
    );
    assert.ok(!line.includes(privateId) && !line.includes('127.0.0.1'));
    assert.equal(trace.failureLine(), null);
});

test('exact reviewed native discovery reset is accepted only as matched first-refusal socket/callback lifetime', async () => {
    for (const kind of [
        'matched',
        'off',
        'wrong-syscall',
        'unpaired',
        'wrong-error-identity',
        'before-refusal',
    ]) {
        const f = shippingSshMemory(kind !== 'off');
        await f.fixture.start();
        const client = f.connect();
        if (kind !== 'before-refusal') client.emit('error', { code: 3 });
        const reset = { code: 'ECONNRESET', syscall: kind === 'wrong-syscall' ? 'write' : 'read' };
        client.socket.emit('error', reset);
        if (kind === 'matched' || kind === 'wrong-error-identity')
            client.emit('error', kind === 'matched' ? reset : { ...reset });
        client.end();
        await f.pulse();
        const observed = f.fixture.snapshot();
        assert.equal(observed.failed, kind !== 'matched', kind);
        assert.equal(observed.counts.passwordAccepted, 0);
        assert.equal(observed.sockets + observed.clients, 0);
        if (kind !== 'matched') await assert.rejects(f.fixture.failure);
        await f.fixture.close().catch(() => {});
        await f.fixture.closed.catch(() => {});
        assert.throws(() => f.fixture.verifyComplete());
    }
});
