import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { createServer } from 'node:https';
import { exactWebGatewayLoopbackOrigin } from './diagnostic-gateway-http.mjs';

const requestLimit = 64 * 1024;
const responseLimit = 2 * 1024 * 1024;
const routes = [
    [/^\/api\/health$/, 'GET'],
    [/^\/api\/(?:fingerprint|sessions)$/, 'POST'],
    [/^\/api\/sessions\/[A-Za-z0-9_-]{32}\/(?:clock|snapshot)$/, 'POST'],
    [/^\/api\/sessions\/[A-Za-z0-9_-]{32}$/, 'DELETE'],
];
const names = [
    'origin',
    'authorization',
    'content-type',
    'access-control-request-method',
    'access-control-request-headers',
];
const responseNames = [
    'access-control-allow-origin',
    'access-control-allow-headers',
    'access-control-allow-methods',
    'access-control-max-age',
    'content-type',
    'cache-control',
    'x-content-type-options',
    'vary',
];

function headersOnly(source, allowed) {
    const headers = {};
    for (const key of allowed) {
        const value = source[key];
        if (value === undefined) continue;
        assert.ok(typeof value === 'string' && value.length <= 4096);
        headers[key] = value;
    }
    return headers;
}

export function inspectPairRequest(method, pathname, headers, origin) {
    assert.equal(origin, exactWebGatewayLoopbackOrigin(origin));
    if (typeof pathname !== 'string' || pathname.length > 128) return false;
    const selected = routes.find(([pattern]) => pattern.test(pathname));
    return (
        !!selected &&
        headers.origin === origin &&
        (method === selected[1] ||
            (method === 'OPTIONS' && headers['access-control-request-method'] === selected[1]))
    );
}

// This diagnostic classification never participates in admission or forwarding.
export function pairRefusalClass(method, pathname, headers, origin, closing) {
    const session =
        typeof pathname === 'string' && pathname.length <= 128
            ? /^\/api\/sessions\/[A-Za-z0-9_-]{32}(?:\/(.*))?$/.exec(pathname)
            : null;
    const route =
        pathname === '/api/health'
            ? 'health'
            : pathname === '/api/fingerprint'
              ? 'fingerprint'
              : pathname === '/api/sessions'
                ? 'session-create'
                : pathname === '/api/connection-attempts/cancel'
                  ? 'connection-cancel'
                  : !session
                    ? 'unknown'
                    : session[1] === undefined
                      ? 'session-delete'
                      : ['clock', 'snapshot', 'heartbeat', 'network-cache'].includes(session[1])
                        ? session[1]
                        : /^terminal(?:\/[A-Za-z0-9_-]+(?:\/(?:resize|input))?)?$/.test(session[1])
                          ? 'terminal'
                          : /^automation(?:\/[A-Za-z0-9_-]+){0,2}$/.test(session[1])
                            ? 'automation'
                            : 'unknown';
    const finiteMethod = (value) =>
        ['GET', 'POST', 'DELETE', 'OPTIONS', 'HEAD'].includes(value) ? value : 'other';
    const demanded = headers['access-control-request-method'];
    const preflight =
        method !== 'OPTIONS'
            ? 'not-options'
            : demanded === undefined
              ? 'absent'
              : ['GET', 'POST', 'DELETE'].includes(demanded)
                ? demanded
                : 'invalid';
    const originClass =
        headers.origin === undefined ? 'absent' : headers.origin === origin ? 'exact' : 'different';
    return [
        route,
        finiteMethod(method),
        preflight,
        originClass,
        closing === true ? 'closing' : 'open',
    ].join(':');
}

async function read(message, limit) {
    let n = 0;
    const raw = [];
    for await (const chunk of message) {
        n += chunk.length;
        assert.ok(n <= limit);
        raw.push(Buffer.from(chunk));
    }
    assert.equal(message.complete, true);
    return Buffer.concat(raw);
}

async function relay(upstreamPort, method, url, headers, body) {
    let upstream;
    const response = new Promise((resolve, reject) => {
        upstream = httpRequest(
            {
                hostname: '127.0.0.1',
                family: 4,
                port: upstreamPort,
                path: url,
                method,
                agent: false,
                headers: { ...headers, Connection: 'close', 'Content-Length': body.length },
            },
            resolve,
        );
        upstream.once('error', reject);
    });
    const actuallyClosed = new Promise((resolve) => upstream.once('close', resolve));
    upstream.end(body);
    try {
        const observed = await response;
        assert.equal(observed.socket.remoteAddress, '127.0.0.1');
        assert.equal(observed.socket.remotePort, upstreamPort);
        const raw = await read(observed, responseLimit);
        assert.ok(
            Number.isInteger(observed.statusCode) &&
                observed.statusCode >= 200 &&
                observed.statusCode <= 599 &&
                (observed.statusCode < 300 || observed.statusCode >= 400),
        );
        return {
            status: observed.statusCode,
            headers: headersOnly(observed.headers, responseNames),
            body: raw,
        };
    } finally {
        await actuallyClosed;
    }
}

/** Test-only controlled HTTPS boundary, not a Gateway, browser bypass or generic proxy.
 * Only one owned literal origin and a finite public path/method set can reach the fixed loopback
 * upstream. No replay, redirect, alternate destination, credential logging or returned body logging. */
export async function openWebPairTlsBoundary({
    key,
    cert,
    origin,
    upstreamPort = 58731,
    observeClose = () => {},
}) {
    const failed = (value) => observeClose('failure', value);
    const phase = (value) => observeClose('phase', value);
    assert.ok(
        Buffer.isBuffer(key) &&
            key.length <= 32768 &&
            Buffer.isBuffer(cert) &&
            cert.length <= 32768,
    );
    assert.ok(Number.isInteger(upstreamPort) && upstreamPort >= 1024 && upstreamPort <= 65535);
    exactWebGatewayLoopbackOrigin(origin);
    const sockets = new Set(),
        socketJoins = new Set(),
        tasks = new Set();
    let failure,
        closing = false,
        closes = 0,
        requests = 0,
        rejected = 0;
    const refusalBuckets = new Map();
    let refusalOther = 0;
    const observeRefusal = (method, url, headers) => {
        const key = pairRefusalClass(method, url, headers, origin, closing);
        if (!refusalBuckets.has(key) && refusalBuckets.size >= 16)
            refusalOther = Math.min(65535, refusalOther + 1);
        else refusalBuckets.set(key, Math.min(65535, (refusalBuckets.get(key) ?? 0) + 1));
    };
    const successTopology = () => ({
        requests,
        rejected,
        sockets: sockets.size,
        handlers: tasks.size,
        closeCallbacks: closes,
        credentialsRetained: false,
        releaseAcceptance: false,
    });
    const server = createServer(
        { key, cert, minVersion: 'TLSv1.2', requestTimeout: 30000, headersTimeout: 15000 },
        (req, res) => {
            const task = (async () => {
                try {
                    const method = req.method,
                        url = req.url,
                        headers = headersOnly(req.headers, names);
                    assert.equal(req.socket.remoteAddress, '127.0.0.1');
                    if (closing || !inspectPairRequest(method, url, headers, origin)) {
                        rejected++;
                        observeRefusal(method, url, headers);
                        req.resume();
                        res.writeHead(403, { Connection: 'close' }).end();
                        return;
                    }
                    assert.ok(++requests <= 16 && tasks.size < 8);
                    const body = await read(req, requestLimit);
                    if (method !== 'POST') assert.equal(body.length, 0);
                    const result = await relay(upstreamPort, method, url, headers, body);
                    res.writeHead(result.status, { ...result.headers, Connection: 'close' });
                    res.end(result.body);
                } catch {
                    failure = true;
                    failed('request');
                    req.resume();
                    if (!res.headersSent) res.writeHead(502, { Connection: 'close' });
                    if (!res.writableEnded) res.end();
                }
            })();
            const acknowledged = new Promise((resolve) => res.once('close', resolve));
            const joined = Promise.all([task, acknowledged]);
            tasks.add(joined);
            void joined.then(
                () => tasks.delete(joined),
                () => {
                    failure = true;
                    failed('handler-join');
                },
            );
        },
    );
    server.on('connection', (socket) => {
        sockets.add(socket);
        const joined = new Promise((resolve) => {
            socket.once('close', () => {
                sockets.delete(socket);
                socketJoins.delete(joined);
                resolve();
            });
        });
        socketJoins.add(joined);
    });
    server.on('tlsClientError', () => {
        failure = true;
        failed('tls-protocol');
    });
    server.on('error', () => {
        failure = true;
        failed('listener-error');
    });
    const listening = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    await listening;
    const address = server.address();
    assert.equal(address.address, '127.0.0.1');
    assert.ok(Number.isSafeInteger(address.port) && address.port >= 1024 && address.port <= 65535);
    let close;
    return Object.freeze({
        url: 'https://127.0.0.1:' + address.port,
        refusalSummary: () => ({
            counts: Object.fromEntries([...refusalBuckets].sort(([a], [b]) => a.localeCompare(b))),
            other: refusalOther,
        }),
        close() {
            if (close) return close;
            closing = true;
            close = (async () => {
                phase('listener-callback');
                await new Promise((resolve, reject) =>
                    server.close((err) => {
                        closes++;
                        if (err) {
                            failed('listener-callback');
                            reject(err);
                        } else resolve();
                    }),
                );
                phase('handler-socket-joins');
                try {
                    await Promise.all([...tasks, ...socketJoins]);
                } catch (error) {
                    failed('join');
                    throw error;
                }
                phase('retirement-predicates');
                assert.equal(failure, undefined);
                try {
                    assert.equal(server.listening, false);
                    assert.equal(closes, 1);
                    assert.equal(sockets.size + tasks.size, 0);
                } catch (error) {
                    failed('ownership');
                    throw error;
                }
                phase('settled');
                return successTopology();
            })();
            return close;
        },
    });
}
