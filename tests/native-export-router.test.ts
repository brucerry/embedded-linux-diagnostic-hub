import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeExportRouter } from '../electron/native-export-router';
const u = 'file:///test/index.html';
const v = { op: 'start', id: 1, format: 'json', scope: {} };
function gateOnce<T>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((done, fail) => {
        resolve = done;
        reject = fail;
    });
    return { promise, resolve, reject };
}
test('untrusted sender or subframe never opens host; current document rechecked after readiness', async () => {
    const f = { url: u },
        wc = { mainFrame: f };
    const win = { webContents: wc, isDestroyed: () => false };
    const opening = gateOnce<any>();
    let requests = 0,
        saves = 0;
    const router = createNativeExportRouter({
        window: () => win,
        appUrl: u,
        open: () => {
            requests++;
            return opening.promise;
        },
        unresolved: () => false,
        running: () => true,
    });
    assert.throws(() => router.dispatch({ sender: {}, senderFrame: f }, v), /Untrusted/);
    assert.throws(() => router.dispatch({ sender: wc, senderFrame: { url: u } }, v), /Untrusted/);
    assert.equal(requests, 0);
    const a = router.dispatch({ sender: wc, senderFrame: f }, v);
    wc.mainFrame = { url: u };
    assert.throws(
        () => router.dispatch({ sender: wc, senderFrame: wc.mainFrame }, v),
        /without lifecycle reset/,
    );
    opening.resolve({
        async exportOwned() {
            saves++;
            return 'saved';
        },
    });
    await assert.rejects(a, /retired/);
    assert.equal(saves, 0);
    await router.rotate();
    assert.equal(await router.dispatch({ sender: wc, senderFrame: wc.mainFrame }, v), 'saved');
    assert.equal(saves, 1);
});
test('early navigation retires exact pending Save; app closing cannot launch', async () => {
    const f = { url: u },
        wc = { mainFrame: f };
    const win = { webContents: wc, isDestroyed: () => false };
    const opening = gateOnce<any>();
    let running = true;
    const router = createNativeExportRouter({
        window: () => win,
        appUrl: u,
        open: () => opening.promise,
        unresolved: () => false,
        running: () => running,
    });
    const a = router.dispatch({ sender: wc, senderFrame: f }, v);
    const drained = router.rotate();
    running = false;
    assert.throws(() => router.dispatch({ sender: wc, senderFrame: f }, v), /closed/);
    opening.resolve({
        exportOwned() {
            throw Error('unexpected');
        },
    });
    assert.equal(await a, 'cancelled');
    assert.equal(await drained, 'cancelled');
});
