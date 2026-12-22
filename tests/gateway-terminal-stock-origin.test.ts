import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { request } from 'node:http';
import { createGateway } from '../gateway/server.ts';
import { startGatewayTerminalStreamOwner } from './fixtures/gateway-terminal-stream-owner.mjs';

test(
    'actual stock origin middleware: former missing Origin is 403, fixed origin reaches terminal route without claiming a session or semantic pass',
    { timeout: 2000 },
    async () => {
        const token = 'a'.repeat(64);
        const origin = 'http://127.0.0.1';
        const gateway = createGateway({
            token,
            origins: [origin],
            targets: [{ host: '127.0.0.1', port: 58732, fingerprint: 'SHA256:' + 'A'.repeat(43) }],
        });
        gateway.server.listen(0, '127.0.0.1');
        await once(gateway.server, 'listening');
        try {
            const address = gateway.server.address();
            assert.ok(address && typeof address === 'object');
            for (const mode of [
                'former-missing-origin',
                'different-origin',
                'expected-origin',
            ] as const) {
                let status,
                    responseOrigin,
                    dispatched = 0;
                const owner = startGatewayTerminalStreamOwner({
                    request(options: any, callback: any) {
                        assert.equal(++dispatched, 1);
                        assert.equal(options.headers.Origin, origin);
                        const headers = { ...options.headers };
                        if (mode === 'former-missing-origin') delete headers.Origin;
                        if (mode === 'different-origin') headers.Origin = 'http://127.0.0.1:1';
                        return request({ ...options, headers }, (response) => {
                            status = response.statusCode;
                            responseOrigin = response.headers['access-control-allow-origin'];
                            callback(response);
                        });
                    },
                    port: address.port,
                    token,
                    session: 'A'.repeat(32),
                    id: 'B'.repeat(32),
                });
                await assert.rejects(owner.ready);
                await assert.rejects(owner.result);
                assert.throws(() => owner.authorizeDisconnect());
                assert.deepEqual(await owner.closed, {
                    physicalCloseObserved: true,
                    semanticPass: false,
                });
                assert.equal(status, mode === 'expected-origin' ? 404 : 403);
                assert.equal(responseOrigin, mode === 'expected-origin' ? origin : undefined);
                assert.equal(gateway.ownershipSnapshot.sessions, 0);
            }
        } finally {
            await gateway.close();
        }
        assert.equal(gateway.ownershipSnapshot.httpSockets, 0);
        assert.equal(gateway.ownershipSnapshot.requestTasks, 0);
    },
);
