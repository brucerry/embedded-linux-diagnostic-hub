import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';
import { ownedNativeExport } from '../electron/capture-export-owner';
import { saveCaptureExport } from '../electron/capture-store.ts';
function gateOnce<T>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((done, fail) => {
        resolve = done;
        reject = fail;
    });
    return { promise, resolve, reject };
}
test('duplicate same-signal cancel joins exact writer and stale owners cannot replace it', async () => {
    const d = await fs.mkdtemp(path.join(os.tmpdir(), 'hub-owned-native-')),
        f = path.join(d, 'report');
    const a = {},
        b = {},
        ctrl = ownedNativeExport(() => false),
        held = gateOnce<void>(),
        gate = gateOnce<void>();
    try {
        await fs.writeFile(f, 'old');
        const r = ctrl.start(a, 1, async (signal) => {
            async function* gen() {
                yield Buffer.from('partial');
                held.resolve();
                await gate.promise;
                yield Buffer.from('end');
            }
            await saveCaptureExport(f, gen(), true, signal);
            return true;
        });
        await held.promise;
        assert.throws(() => ctrl.cancel(b, 1), /Foreign/);
        assert.equal(ctrl.cancel(a, 1), r);
        assert.equal(ctrl.cancel(a, 1), r);
        assert.throws(() => ctrl.start(b, 1, async () => true), /busy/);
        const before = await fs.readFile(f, 'utf8');
        assert.equal(before, 'old');
        gate.resolve();
        assert.equal(await r, 'cancelled');
        assert.equal(ctrl.status(), 'idle');
        assert.throws(() => ctrl.start(a, 1, async () => true), /Stale/);
        assert.equal(await ctrl.start(a, 2, async () => true), 'saved');
    } finally {
        gate.resolve();
        await fs.rm(d, { recursive: true, force: true });
    }
});
test('blocked cleanup is retained and cannot be cleared by reset or replacement', async () => {
    const a = {},
        b = {},
        blocked = Error('owned cleanup failed'),
        ctrl = ownedNativeExport((e) => e === blocked);
    const r = ctrl.start(a, 7, async () => {
        throw blocked;
    });
    await assert.rejects(r, (e) => e === blocked);
    assert.equal(ctrl.status(), 'unresolved');
    await assert.rejects(ctrl.reset(a), (e) => e === blocked);
    assert.throws(() => ctrl.start(a, 8, async () => true), /retired/);
    assert.throws(() => ctrl.start(b, 1, async () => true), /busy/);
});
test('reset of foreign generation leaves exact original; completed save leads', async () => {
    const a = {},
        b = {},
        ctrl = ownedNativeExport(() => false),
        gate = gateOnce<void>();
    let observed = false;
    const r = ctrl.start(a, 1, async (s) => {
        await gate.promise;
        observed = s.aborted;
        return true;
    });
    assert.equal(await ctrl.reset(b), undefined);
    assert.throws(() => ctrl.cancel(b, 1), /retired/);
    gate.resolve();
    assert.equal(await r, 'saved');
    assert.equal(observed, false);
});
