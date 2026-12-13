import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NativeCaptureHost } from '../electron/capture-host.ts';
import { isCaptureExportCleanupFailure } from '../electron/capture-store.ts';
import { CaptureWriter } from '../shared/capture-writer.ts';
function gateOnce() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
        resolve = done;
    });
    return { promise, resolve };
}

test('unconfirmed native export pin cleanup remains blocked after renderer reset', async () => {
    const d = await fs.mkdtemp(path.join(os.tmpdir(), 'hub-capture-unconfirmed-pin-'));
    const entered = gateOnce(),
        gate = gateOnce();
    const file = path.join(d, 'old-report.json');
    const host = await NativeCaptureHost.open(d, { profileOwned: true }, async () => {
        entered.resolve();
        await gate.promise;
        return file;
    });
    const store = (host as any).store;
    try {
        await fs.writeFile(file, 'old-report');
        const stamp = '2026-12-12T04:02:28.000Z';
        const w = await CaptureWriter.begin(store, {
            transport: 'serial',
            receiveTimeSource: 'local-client',
            runId: 'fixture',
            stepId: 'one',
            name: 'Synthetic result',
            command: 'fixture',
            startedAt: stamp,
        });
        await w.append(Buffer.from('retained bytes'), stamp, 'serial');
        const c = await w.finish('prompt-observed');
        const original = store.pin.bind(store);
        store.pin = async () => {
            const pin = await original();
            return {
                through: pin.through,
                release: async () => {
                    await pin.release();
                    throw new Error('Synthetic acknowledgement loss.');
                },
            };
        };
        const owner = {},
            scope = { ids: [c.id] };
        const save = host.exportOwned(owner, 1, 'json', scope);
        await entered.promise;
        assert.equal(host.cancelOwnedExport(owner, 1), save);
        gate.resolve();
        await assert.rejects(save, isCaptureExportCleanupFailure);
        assert.equal(await fs.readFile(file, 'utf8'), 'old-report');
        await host.reset();
        assert.equal((await host.dispatch({ op: 'page' })).ok, true);
        assert.deepEqual(await host.dispatch({ op: 'delete', id: c.id }), {
            ok: false,
            error: { code: 'busy', message: 'Native export cleanup is not confirmed.' },
        });
        assert.equal((await host.dispatch({ op: 'export', format: 'json', scope })).ok, false);
        assert.throws(() => host.exportOwned({}, 1, 'json', scope), /busy/);
        await assert.rejects(host.shutdown(), /Native capture shutdown failed/);
    } finally {
        gate.resolve();
        await host.shutdown().catch(() => {});
        await fs.rm(d, { recursive: true, force: true });
    }
});
