import assert from 'node:assert/strict';

const gatewayOrigin = 'http://127.0.0.1'; // Exact stock private diagnostic origin.
const marker = Buffer.from('HUB_OWNED_PTY_READY\r\n');
const retained = new Set();
const deferred = () => {
    let resolve, reject;
    const promise = new Promise((yes, no) => {
        resolve = yes;
        reject = no;
    });
    void promise.catch(() => {});
    return { promise, resolve, reject };
};
const keys = (value, names) => assert.deepEqual(Object.keys(value).sort(), names.sort());

/** One diagnostic-only live stream. Caller controls real session DELETE separately.
 * No terminal input, stream cancellation, forced timeout, or route substitution. */
export function startGatewayTerminalStreamOwner({
    request,
    token,
    session,
    id,
    port,
    observe = () => {},
}) {
    assert.equal(typeof request, 'function');
    assert.match(token, /^[a-f0-9]{64}$/);
    assert.match(session, /^[A-Za-z0-9_-]{32}$/);
    assert.match(id, /^[A-Za-z0-9_-]{32}$/);
    assert.ok(Number.isSafeInteger(port) && port >= 1024 && port <= 65535);
    const ready = deferred(),
        result = deferred(),
        closed = deferred(),
        response = deferred();
    let readySeen = false,
        deleteIntent = false,
        socketRetired = false,
        failed = false;
    const owner = Object.freeze({
        ready: ready.promise,
        observe,
        result: result.promise,
        closed: closed.promise,
        authorizeDisconnect() {
            assert.ok(readySeen && !deleteIntent && !socketRetired);
            deleteIntent = true;
        },
    });
    retained.add(owner);
    const fail = () => {
        if (failed) return;
        failed = true;
        observe('terminal-http-nonpass');
        const error = Error('Gateway terminal stream proof refused; uncertain custody retained.');
        ready.reject(error);
        result.reject(error);
    };
    let req;
    try {
        const bytes = Buffer.from(JSON.stringify({ id, cols: 80, rows: 24 }));
        req = request(
            {
                hostname: '127.0.0.1',
                family: 4,
                port,
                method: 'POST',
                agent: false,
                path: '/api/sessions/' + session + '/terminal',
                headers: {
                    Origin: gatewayOrigin,
                    Authorization: 'Bearer ' + token,
                    'Content-Type': 'application/json',
                    'Content-Length': bytes.length,
                    Connection: 'close',
                },
            },
            response.resolve,
        );
        const requestClose = new Promise((resolve) => req.once('close', resolve));
        let socket;
        const wireClose = deferred();
        req.once('socket', (observed) => {
            try {
                assert.ok(!socket && observed && !observed.destroyed);
                socket = observed;
                observed.once('close', () => wireClose.resolve(true));
            } catch {
                fail();
            }
        });
        req.once('error', () => {
            fail();
            response.reject(Error('Terminal transport failed.'));
        });
        observe('terminal-http-request');
        req.end(bytes);
        void (async () => {
            let responseClose, res;
            try {
                res = await response.promise;
                observe('terminal-http-response');
                responseClose = new Promise((resolve) => res.once('close', resolve));
                let opening = false,
                    opened = false,
                    finished = false,
                    count = 0,
                    sequence = 0,
                    total = 0;
                let tail = Buffer.alloc(0),
                    decoded = Buffer.alloc(0),
                    semanticError = false;
                try {
                    assert.equal(res.statusCode, 200);
                    assert.equal(res.socket.remoteAddress, '127.0.0.1');
                    assert.equal(res.socket.remotePort, port);
                    assert.equal(res.headers['content-type'], 'application/x-ndjson');
                    assert.equal(res.headers['access-control-allow-origin'], gatewayOrigin);
                } catch {
                    semanticError = true;
                    fail();
                }
                for await (const chunk of res) {
                    if (semanticError) continue; // drain without storing, waiting for real ownership return
                    try {
                        total += chunk.length;
                        assert.ok(total <= 4096);
                        tail = Buffer.concat([tail, chunk]);
                        for (;;) {
                            const n = tail.indexOf(10);
                            if (n < 0) break;
                            const frame = JSON.parse(
                                new TextDecoder('utf-8', { fatal: true }).decode(
                                    tail.subarray(0, n),
                                ),
                            );
                            tail = tail.subarray(n + 1);
                            assert.ok(
                                ++count <= 16 &&
                                    frame &&
                                    typeof frame === 'object' &&
                                    !Array.isArray(frame) &&
                                    !finished,
                            );
                            if (Object.keys(frame).length === 0) {
                                assert.ok(opened);
                                continue; // Actual stock keepalive; not counted as readiness.
                            }
                            assert.equal(frame.id, id);
                            if (frame.type === 'state') {
                                keys(frame, ['id', 'type', 'state']);
                                if (frame.state === 'opening') {
                                    assert.ok(!opening && !opened);
                                    opening = true;
                                    observe('terminal-http-opening');
                                } else if (frame.state === 'open') {
                                    assert.ok(opening && !opened);
                                    opened = true;
                                    observe('terminal-http-open');
                                } else {
                                    assert.equal(frame.state, 'closed');
                                    assert.ok(deleteIntent && readySeen);
                                    finished = true;
                                }
                            } else {
                                keys(frame, ['id', 'type', 'sequence', 'data']);
                                assert.equal(frame.type, 'data');
                                assert.ok(opened && !readySeen && !deleteIntent);
                                assert.equal(frame.sequence, ++sequence);
                                assert.match(frame.data, /^[A-Za-z0-9+/]+={0,2}$/);
                                const part = Buffer.from(frame.data, 'base64');
                                assert.equal(part.toString('base64'), frame.data);
                                decoded = Buffer.concat([decoded, part]);
                                assert.ok(
                                    decoded.length <= marker.length &&
                                        marker.subarray(0, decoded.length).equals(decoded),
                                );
                                if (decoded.equals(marker)) {
                                    readySeen = true;
                                    ready.resolve(true);
                                    observe('terminal-http-ready');
                                }
                            }
                        }
                    } catch {
                        semanticError = true;
                        fail();
                    }
                }
                assert.equal(res.complete, true);
                assert.ok(tail.length === 0 && finished && !semanticError);
            } catch {
                fail();
            } finally {
                // A wrong status/origin/frame is still a nonpass; independently join any
                // actually returned HTTP response, request and separately observed TCP socket.
                try {
                    if (res) {
                        assert.ok(responseClose);
                        await responseClose;
                        assert.equal(res.destroyed, true);
                    }
                    await requestClose;
                    assert.ok(socket);
                    await wireClose.promise;
                    assert.equal(socket.destroyed, true);
                    assert.equal(req.destroyed, true);
                    socketRetired = true;
                    observe('terminal-http-physical-close');
                    retained.delete(owner);
                    closed.resolve(
                        Object.freeze({ physicalCloseObserved: true, semanticPass: !failed }),
                    );
                    if (!failed)
                        result.resolve(
                            Object.freeze({
                                liveOutputBeforeEof: true,
                                terminalHttpEof: true,
                                ownedRequestClosed: true,
                            }),
                        );
                } catch {
                    fail(); // Unknown acquisition or close remains held.
                }
            }
        })();
    } catch {
        fail();
    }
    return owner;
}
