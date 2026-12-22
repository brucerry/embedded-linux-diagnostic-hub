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

function exactTerminalStream(id, live) {
    let opening = false,
        open = false,
        closed = false,
        seq = 0,
        frames = 0;
    let tail = Buffer.alloc(0),
        data = Buffer.alloc(0);
    const marker = Buffer.from('HUB_OWNED_PTY_READY\r\n');
    const keys = (x, fields) => assert.deepEqual(Object.keys(x).sort(), fields.sort());
    return {
        accept(chunk) {
            tail = Buffer.concat([tail, chunk]);
            for (;;) {
                const lf = tail.indexOf(10);
                if (lf < 0) break;
                const row = JSON.parse(
                    new TextDecoder('utf-8', { fatal: true }).decode(tail.subarray(0, lf)),
                );
                tail = tail.subarray(lf + 1);
                assert.ok(
                    ++frames <= 16 &&
                        row &&
                        typeof row === 'object' &&
                        !Array.isArray(row) &&
                        !closed,
                );
                if (!Object.keys(row).length) {
                    assert.ok(open);
                    continue;
                }
                assert.equal(row.id, id);
                if (row.type === 'state') {
                    keys(row, ['id', 'type', 'state']);
                    if (row.state === 'opening') {
                        assert.ok(!opening && !open);
                        opening = true;
                    } else if (row.state === 'open') {
                        assert.ok(opening && !open);
                        open = true;
                    } else {
                        assert.equal(row.state, 'closed');
                        assert.ok(open && live.deletionSubmitted && data.equals(marker));
                        closed = true;
                    }
                } else {
                    keys(row, ['id', 'type', 'sequence', 'data']);
                    assert.equal(row.type, 'data');
                    assert.ok(open && !live.deletionSubmitted && !data.equals(marker));
                    assert.equal(row.sequence, ++seq);
                    assert.match(row.data, /^[A-Za-z0-9+/]+={0,2}$/);
                    const part = Buffer.from(row.data, 'base64');
                    assert.equal(part.toString('base64'), row.data);
                    data = Buffer.concat([data, part]);
                    assert.ok(
                        data.length <= marker.length &&
                            marker.subarray(0, data.length).equals(data),
                    );
                }
            }
        },
        ready: () => data.equals(marker),
        verifyClosed() {
            assert.ok(open && closed && tail.length === 0 && data.equals(marker));
        },
    };
}

async function relayLiveTerminal({ upstreamPort, url, headers, body, origin, downstream, live }) {
    const form = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
    assert.deepEqual(Object.keys(form).sort(), ['cols', 'id', 'rows']);
    assert.equal(form.cols, 80);
    assert.equal(form.rows, 24);
    assert.match(form.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const witness = exactTerminalStream(form.id, live);
    let request;
    const response = new Promise((resolve, reject) => {
        request = httpRequest(
            {
                hostname: '127.0.0.1',
                family: 4,
                port: upstreamPort,
                path: url,
                method: 'POST',
                agent: false,
                headers: { ...headers, Connection: 'close', 'Content-Length': body.length },
            },
            resolve,
        );
        request.once('error', reject);
    });
    const requestClose = new Promise((resolve) => request.once('close', resolve));
    let overdue = false;
    const deadline = setTimeout(() => {
        overdue = true;
    }, 25000);
    request.end(body);
    try {
        const upstream = await response;
        const responseClose = new Promise((resolve) => upstream.once('close', resolve));
        let admitted = false,
            bytes = 0,
            chunks = 0,
            invalid = false;
        try {
            assert.equal(upstream.socket.remoteAddress, '127.0.0.1');
            assert.equal(upstream.socket.remotePort, upstreamPort);
            assert.equal(upstream.statusCode, 200);
            assert.equal(upstream.headers['content-type'], 'application/x-ndjson');
            assert.equal(upstream.headers['access-control-allow-origin'], origin);
            assert.equal(upstream.headers['cache-control'], 'no-store, no-transform');
            assert.equal(upstream.headers['x-content-type-options'], 'nosniff');
            assert.equal(upstream.headers['x-accel-buffering'], 'no');
            const selected = headersOnly(upstream.headers, [...responseNames, 'x-accel-buffering']);
            downstream.writeHead(200, { ...selected, Connection: 'close' });
            downstream.flushHeaders();
            admitted = true;
        } catch {
            invalid = true;
        }
        for await (const chunk of upstream) {
            if (!admitted || invalid) continue; // No redirected or uncertain body can escape.
            try {
                assert.ok(!overdue && !downstream.destroyed);
                assert.ok((bytes += chunk.length) <= 4096 && ++chunks <= 64);
                witness.accept(chunk);
                await new Promise((resolve, reject) =>
                    downstream.write(chunk, (error) => (error ? reject(error) : resolve())),
                );
                if (witness.ready()) live.streamReady();
            } catch {
                invalid = true;
            }
        }
        await responseClose;
        assert.ok(
            admitted &&
                !invalid &&
                !overdue &&
                upstream.complete &&
                bytes > 0 &&
                !downstream.destroyed,
        );
        witness.verifyClosed();
        assert.equal(live.deletionSubmitted, true);
        await live.deletion;
        assert.ok(live.deletionAccepted && !overdue);
        downstream.end();
    } finally {
        await requestClose;
        clearTimeout(deadline);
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
    enableExactTerminal = false,
}) {
    assert.equal(typeof enableExactTerminal, 'boolean');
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
    let readyResolve, readyReject;
    const terminalReady = new Promise((yes, no) => {
        readyResolve = yes;
        readyReject = no;
    });
    void terminalReady.catch(() => {});
    const rejectTerminal = () =>
        readyReject(Error('Exact stock terminal ready observation failed.'));

    let live = null,
        sessionCreated = false,
        terminalPreflights = 0,
        terminalPreflightAccepted = false,
        terminalStarts = 0,
        terminalEnded = false;
    function exactTerminal(method, url, headers) {
        if (
            !enableExactTerminal ||
            !live ||
            live.deletionSubmitted ||
            url !== live.path + '/terminal' ||
            headers.origin !== origin
        )
            return false;
        if (method === 'OPTIONS') {
            const requested = headers['access-control-request-headers']
                ?.split(',')
                .map((v) => v.trim().toLowerCase())
                .sort();
            return (
                terminalStarts === 0 &&
                terminalPreflights === 0 &&
                headers['access-control-request-method'] === 'POST' &&
                requested?.length === 2 &&
                requested[0] === 'authorization' &&
                requested[1] === 'content-type'
            );
        }
        return (
            method === 'POST' &&
            terminalPreflights === 1 &&
            terminalPreflightAccepted &&
            terminalStarts === 0 &&
            headers.authorization === live.authorization &&
            headers['content-type'] === 'application/json'
        );
    }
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
                    const terminal = exactTerminal(method, url, headers);
                    if (
                        closing ||
                        (!terminal && !inspectPairRequest(method, url, headers, origin))
                    ) {
                        rejected++;
                        observeRefusal(method, url, headers);
                        req.resume();
                        res.writeHead(403, { Connection: 'close' }).end();
                        return;
                    }
                    assert.ok(++requests <= 16 && tasks.size < 8);
                    if (terminal) {
                        if (method === 'OPTIONS') terminalPreflights++;
                        else terminalStarts++;
                    }
                    let deletion = false;
                    if (enableExactTerminal && live && method === 'DELETE' && url === live.path) {
                        assert.equal(headers.authorization, live.authorization);
                        assert.equal(live.deletionSubmitted, false);
                        live.deletionSubmitted = true;
                        deletion = true;
                    }
                    const body = await read(req, terminal ? 4096 : requestLimit);
                    if (method !== 'POST') assert.equal(body.length, 0);
                    if (terminal && method === 'POST') {
                        await relayLiveTerminal({
                            upstreamPort,
                            url,
                            headers,
                            body,
                            origin,
                            downstream: res,
                            live,
                        });
                        terminalEnded = true;
                        return;
                    }
                    const result = await relay(upstreamPort, method, url, headers, body);
                    if (terminal) {
                        assert.equal(result.status, 204);
                        assert.equal(result.headers['access-control-allow-origin'], origin);
                        assert.equal(result.body.length, 0);
                        terminalPreflightAccepted = true;
                    }
                    if (
                        enableExactTerminal &&
                        method === 'POST' &&
                        url === '/api/sessions' &&
                        result.status === 201
                    ) {
                        assert.equal(sessionCreated, false);
                        assert.match(headers.authorization, /^Bearer [a-f0-9]{64}$/);
                        assert.equal(result.headers['access-control-allow-origin'], origin);
                        const created = JSON.parse(result.body.toString('utf8'));
                        assert.deepEqual(Object.keys(created), ['sessionId']);
                        assert.match(created.sessionId, /^[A-Za-z0-9_-]{32}$/);
                        let resolveDeletion;
                        const deletion = new Promise((resolve) => {
                            resolveDeletion = resolve;
                        });
                        live = {
                            path: '/api/sessions/' + created.sessionId,
                            authorization: headers.authorization,
                            deletionSubmitted: false,
                            deletionAccepted: false,
                            deletion,
                            resolveDeletion,
                            streamReady: () => readyResolve(true),
                        };
                        sessionCreated = true;
                    }
                    if (deletion) {
                        assert.equal(result.status, 200);
                        assert.equal(result.headers['access-control-allow-origin'], origin);
                        assert.deepEqual(JSON.parse(result.body.toString('utf8')), {
                            disconnected: true,
                        });
                        live.deletionAccepted = true;
                        live.resolveDeletion();
                    }
                    res.writeHead(result.status, { ...result.headers, Connection: 'close' });
                    res.end(result.body);
                } catch {
                    live?.resolveDeletion();
                    rejectTerminal();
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
        terminalReady,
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
                    if (enableExactTerminal) {
                        assert.equal(sessionCreated, true);
                        assert.equal(terminalPreflights, 1);
                        assert.equal(terminalStarts, 1);
                        assert.equal(terminalEnded, true);
                        assert.equal(live.deletionAccepted, true);
                        live = null;
                    }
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
