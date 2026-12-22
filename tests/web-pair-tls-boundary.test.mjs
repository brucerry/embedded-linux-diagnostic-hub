import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import https from 'node:https';
import { once } from 'node:events';
import {
    createOwnedWebPairTlsProfile,
    requireStockChromiumSocketPath,
} from '../scripts/lib/web-pair-tls-profile.mjs';
import {
    inspectPairRequest,
    openWebPairTlsBoundary,
    pairRefusalClass,
} from '../scripts/lib/web-pair-tls-boundary.mjs';

const origin = 'http://127.0.0.1:32100',
    path = '/api/fingerprint';
const token = 'public-test-only';
const sent = Buffer.from('{"auth":"password"}');
const answered = Buffer.from('{"finite":"transport-only"}');
function getTLS(url, auth, options = {}) {
    return new Promise((resolve, reject) => {
        const request = https.request(
            url + path,
            {
                ca: auth,
                agent: false,
                method: options.method ?? 'POST',
                headers: {
                    Origin: options.origin ?? origin,
                    Authorization: 'Bearer ' + token,
                    ...(options.method === 'OPTIONS'
                        ? {
                              'Access-Control-Request-Method': 'POST',
                              'Access-Control-Request-Headers': 'authorization,content-type',
                          }
                        : { 'Content-Type': 'application/json', 'Content-Length': sent.length }),
                },
            },
            (response) => {
                const raw = [];
                response.on('data', (c) => raw.push(c));
                response.on('end', () =>
                    resolve({
                        status: response.statusCode,
                        headers: response.headers,
                        body: Buffer.concat(raw),
                    }),
                );
                response.on('error', reject);
            },
        );
        request.on('error', reject);
        request.end(options.method === 'OPTIONS' ? undefined : sent);
    });
}

test('exact pair requests reject paths/methods/origins outside fixed public fields', () => {
    assert.equal(inspectPairRequest('POST', path, { origin }, origin), true);
    assert.equal(
        inspectPairRequest(
            'OPTIONS',
            path,
            { origin, 'access-control-request-method': 'POST' },
            origin,
        ),
        true,
    );
    for (const [method, url, headers] of [
        ['GET', path, { origin }],
        ['POST', path + '?key=test', { origin }],
        ['POST', '/api/sessions/../../api/fingerprint', { origin }],
        ['POST', path, { origin: 'http://127.0.0.1:32101' }],
        ['POST', 'http://127.0.0.1:58731/api/fingerprint', { origin }],
        ['POST', '/api/automation', { origin }],
        ['OPTIONS', path, { origin, 'access-control-request-method': 'DELETE' }],
    ])
        assert.equal(inspectPairRequest(method, url, headers, origin), false);
});

test('real HTTPS-to-HTTP transport preserves exact bounded stock-shaped bytes and closes normally', async () => {
    const tls = await createOwnedWebPairTlsProfile(
        process.env.RUNNER_TEMP,
        process.env.HUB_PRIVATE_CERTUTIL,
    );
    const observed = [];
    const backend = http.createServer(async (req, res) => {
        const all = [];
        for await (const c of req) all.push(c);
        observed.push([
            req.method,
            req.url,
            req.headers.origin,
            req.headers.authorization,
            Buffer.concat(all),
        ]);
        if (req.method === 'OPTIONS') {
            res.writeHead(204, {
                'Access-Control-Allow-Origin': origin,
                'Access-Control-Allow-Methods': 'POST',
                'Access-Control-Allow-Headers': 'Authorization, Content-Type',
            }).end();
        } else {
            res.writeHead(409, {
                'Access-Control-Allow-Origin': origin,
                'Content-Type': 'application/json',
            }).end(answered);
        }
    });
    backend.listen(0, '127.0.0.1');
    await once(backend, 'listening');
    let boundary;
    const events = [];
    try {
        boundary = await openWebPairTlsBoundary({
            ...tls.tlsFiles(),
            origin,
            upstreamPort: backend.address().port,
            observeClose: (...event) => events.push(event),
        });
        const pre = await getTLS(boundary.url, tls.localAuthority(), { method: 'OPTIONS' });
        assert.equal(pre.status, 204);
        assert.equal(pre.headers['access-control-allow-origin'], origin);
        assert.equal(pre.body.length, 0);
        const reply = await getTLS(boundary.url, tls.localAuthority());
        assert.equal(reply.status, 409);
        assert.equal(reply.headers['access-control-allow-origin'], origin);
        assert.deepEqual(reply.body, answered);
        const wrong = await getTLS(boundary.url, tls.localAuthority(), {
            origin: 'http://127.0.0.1:32101',
        });
        assert.equal(wrong.status, 403);
        assert.equal(wrong.headers['access-control-allow-origin'], undefined);
        assert.deepEqual(observed, [
            ['OPTIONS', path, origin, 'Bearer ' + token, Buffer.alloc(0)],
            ['POST', path, origin, 'Bearer ' + token, sent],
        ]);
    } finally {
        try {
            if (boundary) {
                const closed = await boundary.close();
                assert.equal(await boundary.close(), closed);
                assert.deepEqual(events, [
                    ['phase', 'listener-callback'],
                    ['phase', 'handler-socket-joins'],
                    ['phase', 'retirement-predicates'],
                    ['phase', 'settled'],
                ]);
                assert.deepEqual(boundary.refusalSummary(), {
                    counts: { 'fingerprint:POST:not-options:different:open': 1 },
                    other: 0,
                });
                assert.deepEqual(closed, {
                    requests: 2,
                    rejected: 1,
                    sockets: 0,
                    handlers: 0,
                    closeCallbacks: 1,
                    credentialsRetained: false,
                    releaseAcceptance: false,
                });
            }
        } finally {
            await new Promise((resolve, reject) =>
                backend.close((err) => (err ? reject(err) : resolve())),
            );
            await tls.release();
        }
    }
});
test('upstream redirect is never followed or accepted even when transport closes', async () => {
    const tls = await createOwnedWebPairTlsProfile(
        process.env.RUNNER_TEMP,
        process.env.HUB_PRIVATE_CERTUTIL,
    );
    let requests = 0;
    const events = [];
    const backend = http.createServer((req, res) => {
        requests++;
        req.resume();
        res.writeHead(302, {
            Location: 'http://127.0.0.1:9999/not-allowed',
            Connection: 'close',
        }).end();
    });
    backend.listen(0, '127.0.0.1');
    await once(backend, 'listening');
    try {
        const boundary = await openWebPairTlsBoundary({
            ...tls.tlsFiles(),
            origin,
            upstreamPort: backend.address().port,
            observeClose: (...event) => events.push(event),
        });
        const result = await getTLS(boundary.url, tls.localAuthority());
        assert.equal(result.status, 502);
        assert.equal(result.headers.location, undefined);
        assert.equal(requests, 1);
        await assert.rejects(boundary.close());
        assert.deepEqual(events, [
            ['failure', 'request'],
            ['phase', 'listener-callback'],
            ['phase', 'handler-socket-joins'],
            ['phase', 'retirement-predicates'],
        ]);
    } finally {
        await new Promise((resolve, reject) =>
            backend.close((err) => (err ? reject(err) : resolve())),
        );
        await tls.release();
    }
});

test('Linux stock Chromium singleton budget permits the short owned leaf only within byte bound', () => {
    const runner = '/home/runner/work/_temp/';
    assert.doesNotThrow(() =>
        requireStockChromiumSocketPath(runner + 'hub-tls-capability-XXXXXX/trusted/tmp'),
    );
    assert.throws(() =>
        requireStockChromiumSocketPath(runner + 'hub-tls-capability-XXXXXX/trusted/tmpx'),
    );
    assert.throws(() =>
        requireStockChromiumSocketPath(runner + 'hub-stock-pair-https-XXXXXX/chromium-tmp'),
    );
    assert.doesNotThrow(() =>
        requireStockChromiumSocketPath(runner + 'hub-stock-pair-https-XXXXXX/t'),
    );
    assert.throws(() =>
        requireStockChromiumSocketPath(runner + 'hub-tls-capability-XXXXXX/trusted/tmπ'),
    );
    assert.throws(() => requireStockChromiumSocketPath(runner + 'a/../t'));
});

test('refusal taxonomy reports only fixed buckets and never admits a denied request', () => {
    const session = '/api/sessions/' + 'a'.repeat(32);
    const arbitrary = 'private-raw-value';
    for (const [method, path, headers, closing, expected, permitted] of [
        [
            'OPTIONS',
            session + '/heartbeat',
            { origin, 'access-control-request-method': 'POST' },
            false,
            'heartbeat:OPTIONS:POST:exact:open',
            false,
        ],
        [
            'OPTIONS',
            session + '/snapshot',
            { origin, 'access-control-request-method': 'DELETE' },
            false,
            'snapshot:OPTIONS:DELETE:exact:open',
            false,
        ],
        ['OPTIONS', '/api/health', { origin }, false, 'health:OPTIONS:absent:exact:open', false],
        [
            'OPTIONS',
            '/api/health',
            { origin, 'access-control-request-method': arbitrary },
            false,
            'health:OPTIONS:invalid:exact:open',
            false,
        ],
        [
            'POST',
            '/api/connection-attempts/cancel',
            {},
            false,
            'connection-cancel:POST:not-options:absent:open',
            false,
        ],
        [
            'GET',
            session + '/terminal',
            { origin: arbitrary },
            false,
            'terminal:GET:not-options:different:open',
            false,
        ],
        [
            arbitrary,
            '/api/' + arbitrary,
            {},
            true,
            'unknown:other:not-options:absent:closing',
            false,
        ],
        [
            'DELETE',
            session,
            { origin },
            true,
            'session-delete:DELETE:not-options:exact:closing',
            true,
        ],
        ['POST', session + '/clock', { origin }, false, 'clock:POST:not-options:exact:open', true],
    ]) {
        const classification = pairRefusalClass(method, path, headers, origin, closing);
        assert.equal(classification, expected);
        assert.equal(inspectPairRequest(method, path, headers, origin), permitted);
        assert.ok(!classification.includes(arbitrary) && !classification.includes(session));
    }
});
