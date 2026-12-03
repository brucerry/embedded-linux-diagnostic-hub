import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { physicalFS } from '../electron/physical-fs';
import { NativeCaptureHost } from '../electron/capture-host';
import { NativeCaptureStore } from '../electron/capture-store';
import { CaptureWriter } from '../shared/capture-writer';
const stamp = '2026-12-03T00:00:00.000Z';
const data = Buffer.from('known synthetic serial output\r\n');
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const deferred = () => {
    let release!: () => void;
    return {
        promise: new Promise<void>((resolve) => {
            release = resolve;
        }),
        get release() {
            return release;
        },
    };
};
for (const exists of [false, true]) {
    test(
        'serial cancellation settles only after actual partial native write retirement: ' + exists,
        { timeout: 9000 },
        async () => {
            const root = await fs.mkdtemp(path.join(os.tmpdir(), 'serial-cancel-proof.'));
            const profile = path.join(root, 'profile');
            await fs.mkdir(profile);
            const destination = path.join(root, 'report.json');
            const sentinel = Buffer.from('prior authorized destination');
            if (exists) await fs.writeFile(destination, sentinel);
            const store = await NativeCaptureStore.open(profile, { profileOwned: true });
            const writer = await CaptureWriter.begin(store, {
                transport: 'serial',
                receiveTimeSource: 'local-client',
                runId: 'fixture',
                stepId: 'step',
                name: 'Fixture serial',
                command: 'fixture',
                startedAt: stamp,
            });
            await writer.append(data, stamp, 'serial');
            const capture = await writer.finish('prompt-observed');
            await store.close();
            const paused = deferred(),
                resume = deferred();
            let gate = true;
            let tempSize = 0;
            const host = await NativeCaptureHost.open(
                profile,
                { profileOwned: true },
                async () => destination,
            );
            const open = physicalFS.promises.open;
            physicalFS.promises.open = async function (file, ...args) {
                const handle = (await Reflect.apply(open, this, [file, ...args])) as Awaited<
                    ReturnType<typeof open>
                >;
                if (
                    gate &&
                    typeof file === 'string' &&
                    path.dirname(file) === root &&
                    path.basename(file).startsWith('.diagnostic-hub-export-')
                ) {
                    const write = handle.write;
                    handle.write = async function (this: typeof handle, ...parameters: unknown[]) {
                        const result = await Reflect.apply(write, this, parameters);
                        if (gate) {
                            gate = false;
                            tempSize = (await fs.stat(file)).size;
                            assert.ok(tempSize > 0);
                            paused.release();
                            await resume.promise;
                        }
                        return result;
                    } as typeof handle.write;
                }
                return handle;
            };
            const owner = {},
                wrongOwner = {};
            const save = (id: string) =>
                host.dispatch(
                    {
                        op: 'export-controlled',
                        id,
                        format: 'json',
                        scope: { ids: [capture.id], title: 'serial fixture' },
                    },
                    owner,
                );
            const stop = (id: string, caller: object) =>
                host.dispatch({ op: 'cancel-export', id }, caller);
            try {
                const id = randomUUID();
                const completion = save(id);
                await paused.promise;
                const wrong = await stop(id, wrongOwner);
                assert.equal(wrong.ok, false);
                if (!wrong.ok) assert.match(wrong.error.message, /unavailable/);
                let done = false;
                const cancel = stop(id, owner).then((value) => {
                    done = true;
                    return value;
                });
                await new Promise((resolve) => setImmediate(resolve));
                assert.equal(done, false);
                resume.release();
                assert.deepEqual(await cancel, { ok: true, value: 'cancelled' });
                assert.deepEqual(await completion, { ok: true, value: false });
                assert.ok(
                    !(await fs.readdir(root)).some((n) => n.startsWith('.diagnostic-hub-export-')),
                );
                if (exists) assert.deepEqual(await fs.readFile(destination), sentinel);
                else await assert.rejects(fs.lstat(destination), { code: 'ENOENT' });
                assert.equal((await stop(id, owner)).ok, false);
                assert.deepEqual(await save(randomUUID()), {
                    ok: true,
                    value: { saved: true, cleanup: 'complete' },
                });
                const report = JSON.parse(await fs.readFile(destination, 'utf8'));
                assert.equal(report.captures.length, 1);
                assert.equal(report.captures[0].capture.id, capture.id);
                const restored = Buffer.concat(
                    report.captures[0].rawObservations.map((f: { base64: string }) =>
                        Buffer.from(f.base64, 'base64'),
                    ),
                );
                assert.equal(hash(restored), hash(data));
                await host.shutdown();
                const reopened = await NativeCaptureStore.open(profile, { profileOwned: true });
                try {
                    assert.equal((await reopened.page()).records[0].id, capture.id);
                } finally {
                    await reopened.close();
                }
                console.log(
                    JSON.stringify({
                        testedExistingDestination: exists,
                        partialBytes: tempSize,
                        wrongOwnerRefused: true,
                        cleanupJoined: true,
                        sourceRetained: true,
                        unchangedOnCancel: true,
                    }),
                );
            } finally {
                physicalFS.promises.open = open;
                resume.release();
                await host.shutdown();
                await fs.rm(root, { recursive: true, force: true });
            }
        },
    );
}
