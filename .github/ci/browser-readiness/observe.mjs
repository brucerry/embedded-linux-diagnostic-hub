import assert from 'node:assert/strict';

// Bind immediately after BrowserServer creation. No new signals or timeout actions.
export function observeBrowserExit(child, clock = process.hrtime.bigint) {
    const pid = child.pid;
    assert.ok(Number.isSafeInteger(pid) && pid > 0);
    let exitEvent = null;
    let requestedAt = null;
    let resolveExit;
    const event = new Promise((resolve) => { resolveExit = resolve; });
    const recordExit = (code, signal, witnessed) => {
        if (exitEvent !== null) return;
        exitEvent = { pid, code, signal, ns: clock(), witnessed };
        resolveExit(exitEvent);
    };
    child.once('exit', (code, signal) => recordExit(code, signal, true));
    if (child.exitCode !== null || child.signalCode !== null)
        recordExit(child.exitCode, child.signalCode, false);
    return Object.freeze({
        requestClose() {
            assert.equal(requestedAt, null, 'close already requested');
            assert.equal(exitEvent, null, 'browser exited before normal close request');
            requestedAt = clock();
            return requestedAt;
        },
        async read() {
            assert.notEqual(requestedAt, null, 'missing normal-close request');
            const exit = await event;
            assert.ok(exit.witnessed && exit.ns > requestedAt, 'missing ordered direct exit');
            assert.equal(exit.code, 0, 'browser did not exit normally');
            assert.equal(exit.signal, null, 'browser exited on a signal');
            return { ...exit, ns: exit.ns.toString() };
        },
    });
}
