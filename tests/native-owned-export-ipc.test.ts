import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { exportReadyHandler } from '../electron/capture-export-ipc';

function deferred<T = void>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    const promise = new Promise<T>((accept) => {
        resolve = accept;
    });
    return { promise, resolve };
}

const appUrl = 'app://bundle/index.html';
const fixture = () => {
    const frame = { url: appUrl },
        webContents = { mainFrame: frame };
    const window = { isDestroyed: () => false, webContents };
    const events: unknown[][] = [];
    const host = {
        dispatch: (request: unknown) => {
            events.push(['dispatch', request]);
            return 'ordinary';
        },
        begin: (...args: unknown[]) => {
            events.push(['begin', ...args]);
            return 'started';
        },
        cancel: (...args: unknown[]) => {
            events.push(['cancel', ...args]);
            return 'joined';
        },
    };
    let state = { owner: {}, epoch: 0 };
    const current = () => state;
    return {
        frame,
        webContents,
        window,
        host,
        current,
        events,
        event: { sender: webContents, senderFrame: frame },
        reload: () => (state = { owner: {}, epoch: state.epoch + 1 }),
    };
};
test('ordinary operations are unchanged and export binds trusted owner without accepting destination', async () => {
    const x = fixture();
    const run = exportReadyHandler(
        () => x.window,
        appUrl,
        x.current,
        async () => x.host,
    );
    const operationId = randomUUID(),
        scope = { ids: [randomUUID()], title: 'fixture' };
    assert.equal(await run(x.event, { op: 'info' }), 'ordinary');
    assert.equal(
        await run(x.event, { op: 'export-start-owned', operationId, format: 'json', scope }),
        'started',
    );
    assert.equal(await run(x.event, { op: 'export-cancel-owned', operationId }), 'joined');
    assert.deepEqual(x.events, [
        ['dispatch', { op: 'info' }],
        ['begin', x.current().owner, operationId, { op: 'export', format: 'json', scope }],
        ['cancel', x.current().owner, operationId],
    ]);
});
test('unexpected fields and malformed scope/ID are refused before host calls', async () => {
    const x = fixture();
    const run = exportReadyHandler(
        () => x.window,
        appUrl,
        x.current,
        async () => x.host,
    );
    const operationId = randomUUID();
    for (const request of [
        { op: 'export-cancel-owned', operationId, owner: {} },
        { op: 'export-cancel-owned', operationId, epoch: 0 },
        { op: 'export-cancel-owned', operationId: 'invalid' },
        {
            op: 'export-start-owned',
            operationId,
            format: 'json',
            scope: {},
            destination: 'changed',
        },
        {
            op: 'export-start-owned',
            operationId,
            format: 'unknown',
            scope: { ids: [randomUUID()] },
        },
    ])
        await assert.rejects(run(x.event, request));
    assert.equal(x.events.length, 0);
});
test('wrong sender/frame and reload during async host readiness never invoke host', async () => {
    const x = fixture(),
        waiting = deferred<typeof x.host>();
    const run = exportReadyHandler(
        () => x.window,
        appUrl,
        x.current,
        () => waiting.promise,
    );
    const request = { op: 'export-cancel-owned', operationId: randomUUID() };
    await assert.rejects(run({ sender: {}, senderFrame: x.frame }, request), /Untrusted/);
    await assert.rejects(
        run({ sender: x.webContents, senderFrame: { url: appUrl } }, request),
        /Untrusted/,
    );
    const pending = run(x.event, request);
    x.reload();
    waiting.resolve(x.host);
    await assert.rejects(pending, /Renderer changed/);
    assert.equal(x.events.length, 0);
});
