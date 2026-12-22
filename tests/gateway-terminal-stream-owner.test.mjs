import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer, request } from 'node:http';
import { once } from 'node:events';
import { startGatewayTerminalStreamOwner } from './fixtures/gateway-terminal-stream-owner.mjs';
const id = 'x'.repeat(32),
    token = 'a'.repeat(64),
    session = 'S'.repeat(32);
const marker = Buffer.from('HUB_OWNED_PTY_READY\r\n');
for (const mode of [
    'normal',
    'wrong-owner',
    'early-close',
    'bad-type',
    'wrong-data',
    'duplicate-open',
    'skip-opening',
    'duplicate-opening',
]) {
    test(mode + ' live-stream custody control (not product)', { timeout: 2000 }, async () => {
        let response;
        let accepted;
        const served = new Promise((resolve) => {
            accepted = resolve;
        });
        const host = createServer(async (req, res) => {
            try {
                assert.equal(req.method, 'POST');
                assert.equal(req.url, '/api/sessions/' + session + '/terminal');
                assert.equal(req.headers.authorization, 'Bearer ' + token);
                assert.equal(req.headers.origin, 'http://127.0.0.1');
                const chunks = [];
                for await (const bytes of req) chunks.push(bytes);
                assert.deepEqual(JSON.parse(Buffer.concat(chunks)), { id, cols: 80, rows: 24 });
                res.writeHead(200, {
                    'Content-Type':
                        mode === 'bad-type' ? 'application/json' : 'application/x-ndjson',
                    'Access-Control-Allow-Origin': 'http://127.0.0.1',
                });
                res.flushHeaders();
                response = res;
                const send = (frame) => res.write(JSON.stringify(frame) + '\n');
                const opened = {
                    type: 'state',
                    state: 'open',
                    id: mode === 'wrong-owner' ? 'r'.repeat(32) : id,
                };
                const opening = { ...opened, state: 'opening' };
                if (mode !== 'skip-opening') send(opening);
                if (mode === 'duplicate-opening') send(opening);
                send(opened);
                if (mode === 'duplicate-open') send(opened);
                send({
                    type: 'data',
                    sequence: 1,
                    data:
                        mode === 'wrong-data'
                            ? Buffer.from('wrong').toString('base64')
                            : marker.subarray(0, 3).toString('base64'),
                    id,
                });
                if (mode !== 'wrong-data')
                    send({
                        type: 'data',
                        sequence: 2,
                        data: marker.subarray(3).toString('base64'),
                        id,
                    });
                if (mode === 'early-close')
                    res.end(JSON.stringify({ type: 'state', state: 'closed', id }) + '\n');
                accepted(null);
            } catch (error) {
                accepted(error);
                res.end();
            }
        });
        host.listen(0, '127.0.0.1');
        await once(host, 'listening');
        try {
            const owner = startGatewayTerminalStreamOwner({
                request,
                token,
                session,
                id,
                port: host.address().port,
            });
            if (mode === 'normal' || mode === 'early-close') {
                assert.equal(await owner.ready, true);
                assert.equal(await served, null);
                if (mode === 'normal') {
                    assert.equal(response.writableEnded, false);
                    owner.authorizeDisconnect();
                    assert.throws(() => owner.authorizeDisconnect());
                    response.end(JSON.stringify({ type: 'state', state: 'closed', id }) + '\n');
                    assert.deepEqual(await owner.closed, {
                        physicalCloseObserved: true,
                        semanticPass: true,
                    });
                    assert.deepEqual(await owner.result, {
                        liveOutputBeforeEof: true,
                        terminalHttpEof: true,
                        ownedRequestClosed: true,
                    });
                } else await assert.rejects(owner.result);
            } else {
                await assert.rejects(owner.ready);
                await assert.rejects(owner.result);
            }
        } finally {
            assert.equal(await served, null);
            if (!response.writableEnded) response.end();
            await new Promise((resolve, reject) =>
                host.close((error) => (error ? reject(error) : resolve())),
            );
        }
    });
}
