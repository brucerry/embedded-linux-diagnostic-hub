import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import https from 'node:https';
import { once } from 'node:events';
import { openWebPairTlsBoundary } from '../scripts/lib/web-pair-tls-boundary.mjs';
import { createOwnedWebPairTlsProfile } from '../scripts/lib/web-pair-tls-profile.mjs';

const origin = 'http://127.0.0.1:32100',
    token = 'a'.repeat(64),
    id = 'A'.repeat(32);
const session = '/api/sessions/' + id,
    terminal = session + '/terminal';
const terminalId = '01234567-89ab-4def-8123-456789abcdef';
const frame = (x) => JSON.stringify({ id: terminalId, ...x }) + '\n';
const first = Buffer.from(
    frame({ type: 'state', state: 'opening' }) +
        frame({ type: 'state', state: 'open' }) +
        frame({
            type: 'data',
            sequence: 1,
            data: Buffer.from('HUB_OWNED_PTY_READY\r\n').toString('base64'),
        }),
);
const last = Buffer.from(frame({ type: 'state', state: 'closed' }));
function exchange(
    port,
    ca,
    method,
    path,
    { sessionOrigin = origin, auth = token, preflight = 'authorization,content-type' } = {},
) {
    const bytes = Buffer.from(
        path === terminal ? JSON.stringify({ id: terminalId, cols: 80, rows: 24 }) : '{}',
    );
    return new Promise((resolve, reject) => {
        const request = https.request(
            port + path,
            {
                method,
                ca,
                agent: false,
                headers: {
                    Origin: sessionOrigin,
                    ...(method === 'OPTIONS'
                        ? {
                              'Access-Control-Request-Method': 'POST',
                              'Access-Control-Request-Headers': preflight,
                          }
                        : {
                              Authorization: 'Bearer ' + auth,
                              ...(method === 'POST' && {
                                  'Content-Type': 'application/json',
                                  'Content-Length': bytes.length,
                              }),
                          }),
                },
            },
            (res) => resolve({ res, closed }),
        );
        // Connection: close is deliberately independent of browser-side keepalive pooling.
        const closed = once(request, 'close');
        void closed.catch(() => {});
        request.once('error', reject);
        request.end(method === 'POST' ? bytes : undefined);
    });
}
async function consume(value) {
    const { res, closed } = await value;
    const bytes = [];
    for await (const chunk of res) bytes.push(chunk);
    await closed;
    assert.equal(res.complete, true);
    return [res.statusCode, Buffer.concat(bytes)];
}
for (const mode of [
    'success',
    'before-session',
    'wrong-session',
    'duplicate',
    'invalid-route',
    'wrong-origin',
    'wrong-auth',
    'bad-preflight',
    'redirect',
    'early-close',
]) {
    test(mode + ' no-product live TLS terminal boundary', { timeout: 5000 }, async () => {
        const tls = await createOwnedWebPairTlsProfile(
            process.env.RUNNER_TEMP,
            process.env.HUB_PRIVATE_CERTUTIL,
        );
        const cors = { 'Access-Control-Allow-Origin': origin };
        let stream,
            starts = 0,
            preflights = 0,
            deletes = 0,
            terminalWireClosed = false;
        const server = http.createServer(async (req, res) => {
            for await (const ignored of req) void ignored;
            if (req.url === '/api/sessions' && req.method === 'POST') {
                res.writeHead(201, { ...cors, 'Content-Type': 'application/json' }).end(
                    JSON.stringify({ sessionId: id }),
                );
            } else if (req.url === terminal && req.method === 'OPTIONS') {
                preflights++;
                res.writeHead(204, {
                    ...cors,
                    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
                    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
                }).end();
            } else if (req.url === terminal && req.method === 'POST') {
                starts++;
                if (mode === 'redirect') {
                    res.writeHead(302, {
                        ...cors,
                        Location: 'http://127.0.0.1:1/not-followed',
                    }).end();
                    return;
                }
                stream = res;
                res.on('close', () => {
                    terminalWireClosed = true;
                });
                res.writeHead(200, {
                    ...cors,
                    'Content-Type': 'application/x-ndjson',
                    'Cache-Control': 'no-store, no-transform',
                    'X-Content-Type-Options': 'nosniff',
                    'X-Accel-Buffering': 'no',
                });
                res.flushHeaders();
                res.write(first);
                if (mode === 'early-close') res.end(last);
            } else if (req.url === session && req.method === 'DELETE') {
                deletes++;
                stream?.end(last);
                res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }).end(
                    JSON.stringify({ disconnected: true }),
                );
            } else res.writeHead(500, cors).end();
        });
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        let boundary;
        try {
            boundary = await openWebPairTlsBoundary({
                ...tls.tlsFiles(),
                origin,
                upstreamPort: server.address().port,
                enableExactTerminal: true,
            });
            const call = (method, path, options) =>
                exchange(boundary.url, tls.localAuthority(), method, path, options);
            if (mode === 'before-session') {
                const before = await consume(call('OPTIONS', terminal));
                assert.equal(before[0], 403);
                assert.equal(preflights, 0);
            }
            assert.equal((await consume(call('POST', '/api/sessions')))[0], 201);
            if (mode === 'wrong-session')
                assert.equal(
                    (await consume(call('OPTIONS', terminal.replace(id, 'B'.repeat(32)))))[0],
                    403,
                );
            if (mode === 'invalid-route')
                assert.equal((await consume(call('OPTIONS', terminal + '/input')))[0], 403);
            if (mode === 'wrong-origin')
                assert.equal(
                    (
                        await consume(
                            call('OPTIONS', terminal, { sessionOrigin: 'http://127.0.0.1:32101' }),
                        )
                    )[0],
                    403,
                );
            if (mode === 'bad-preflight')
                assert.equal(
                    (
                        await consume(
                            call('OPTIONS', terminal, {
                                preflight: 'authorization,content-type,x-extra',
                            }),
                        )
                    )[0],
                    403,
                );
            assert.equal((await consume(call('OPTIONS', terminal)))[0], 204);
            if (mode === 'wrong-auth')
                assert.equal(
                    (await consume(call('POST', terminal, { auth: 'b'.repeat(64) })))[0],
                    403,
                );
            assert.equal(preflights, 1);
            const opened = await call('POST', terminal);
            if (mode === 'redirect') {
                assert.equal((await consume(opened))[0], 502);
                assert.equal(opened.res.headers.location, undefined);
                await assert.rejects(boundary.close());
            } else {
                assert.equal(opened.res.statusCode, 200);
                assert.equal(opened.res.headers['content-type'], 'application/x-ndjson');
                assert.equal(opened.res.headers['access-control-allow-origin'], origin);
                assert.equal(opened.res.headers['x-accel-buffering'], 'no');
                const it = opened.res[Symbol.asyncIterator]();
                const initially = await it.next();
                if (mode === 'early-close') {
                    // Early EOF is nonpass even if real bytes reached the client.
                    while (!(await it.next()).done) {}
                    await opened.closed;
                    await assert.rejects(boundary.close());
                } else {
                    assert.deepEqual(initially, { value: first, done: false });
                    assert.equal(await boundary.terminalReady, true);
                    assert.equal(stream.writableEnded, false);
                    if (mode === 'duplicate')
                        assert.equal((await consume(call('POST', terminal)))[0], 403);
                    assert.equal((await consume(call('DELETE', session)))[0], 200);
                    assert.deepEqual(await it.next(), { value: last, done: false });
                    assert.equal((await it.next()).done, true);
                    await opened.closed;
                    assert.equal(opened.res.complete, true);
                    const observed = await boundary.close();
                    assert.deepEqual(
                        {
                            requests: observed.requests,
                            sockets: observed.sockets,
                            handlers: observed.handlers,
                            closeCallbacks: observed.closeCallbacks,
                            rejected: observed.rejected,
                        },
                        {
                            requests: 4,
                            sockets: 0,
                            handlers: 0,
                            closeCallbacks: 1,
                            rejected: mode === 'success' ? 0 : 1,
                        },
                    );
                    assert.equal(deletes, 1);
                    assert.equal(terminalWireClosed, true);
                }
            }
            assert.equal(starts, 1);
        } finally {
            if (stream && !stream.writableEnded) stream.end();
            await boundary?.close().catch(() => {});
            await new Promise((resolve, reject) =>
                server.close((error) => (error ? reject(error) : resolve())),
            );
            await tls.release();
        }
    });
}
