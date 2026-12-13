import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { NativeCaptureHost } from '../electron/capture-host';
import { NativeCaptureStore } from '../electron/capture-store';

function deferred<T = void>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    const promise = new Promise<T>((accept) => {
        resolve = accept;
    });
    return { promise, resolve };
}

test('quit joins both routes and enforces their shared capacity', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hub-owned-quit-'));
    const profile = path.join(root, 'profile');
    await fs.mkdir(profile, { mode: 0o700 });
    let host: NativeCaptureHost | undefined;
    const open = deferred<void>(),
        other = deferred<void>(),
        firstDialog = deferred<null>(),
        secondDialog = deferred<null>();
    try {
        let requests = 0;
        host = await NativeCaptureHost.open(profile, { profileOwned: true }, async () => {
            requests++;
            if (requests === 1) {
                open.resolve();
                return firstDialog.promise;
            }
            other.resolve();
            return secondDialog.promise;
        });
        const owner = {},
            request = {
                op: 'export',
                format: 'json',
                scope: { ids: [randomUUID()], title: 'fixture' },
            };
        const job = host.begin(owner, randomUUID(), request);
        await open.promise;
        const legacy = host.dispatch(request);
        await other.promise;
        const refused = await host.begin(owner, randomUUID(), request);
        assert.equal(refused.ok, false);
        if (!refused.ok) assert.equal(refused.error.code, 'busy');
        let finished = false;
        const shutdown = host.shutdown().then(() => {
            finished = true;
        });
        await Promise.resolve();
        assert.equal(finished, false);
        assert.equal((await host.begin(owner, randomUUID(), request)).ok, false);
        firstDialog.resolve(null);
        assert.deepEqual(await job, { ok: true, value: 'dismissed' });
        assert.equal(finished, false);
        secondDialog.resolve(null);
        assert.deepEqual(await legacy, { ok: true, value: false });
        await shutdown;
        assert.deepEqual(await fs.readdir(root), ['profile']);
        const reopened = await NativeCaptureStore.open(profile, { profileOwned: true });
        try {
            assert.equal((await reopened.page()).records.length, 0);
        } finally {
            await reopened.close();
        }
        console.log(
            'Host shares two-export capacity across native routes, joins both dialogs before quit, and reopens cleanly.',
        );
    } finally {
        firstDialog.resolve(null);
        secondDialog.resolve(null);
        await host?.shutdown();
        await fs.rm(root, { recursive: true, force: true });
    }
});
