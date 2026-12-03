import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { NativeCaptureHost } from '../electron/capture-host';
import { NativeCaptureStore } from '../electron/capture-store';
import { physicalFS } from '../electron/physical-fs';
import { CaptureWriter } from '../shared/capture-writer';
const stamp = '2026-12-03T00:00:00.000Z';
const bytes = Buffer.from('exact synthetic serial payload\r\n');
for (const persistent of [false, true]) {
    test(
        'post-publication unlink fault has independent saved/cleanup states: ' + persistent,
        { timeout: 10000 },
        async () => {
            const root = await fs.mkdtemp(path.join(os.tmpdir(), 'native-serial-published.'));
            const profile = path.join(root, 'profile');
            await fs.mkdir(profile);
            const destination = path.join(root, 'report.json');
            const original = physicalFS.promises.unlink;
            const store = await NativeCaptureStore.open(profile, { profileOwned: true });
            const writer = await CaptureWriter.begin(store, {
                transport: 'serial',
                receiveTimeSource: 'local-client',
                runId: 'fixture',
                stepId: 'one',
                name: 'fixture',
                command: 'fixture',
                startedAt: stamp,
            });
            await writer.append(bytes, stamp, 'serial');
            const record = await writer.finish('prompt-observed');
            await store.close();
            let attempts = 0;
            physicalFS.promises.unlink = async function (file, ...rest) {
                if (
                    typeof file === 'string' &&
                    path.dirname(file) === root &&
                    path.basename(file).startsWith('.diagnostic-hub-export-')
                ) {
                    attempts++;
                    assert.ok((await fs.stat(destination)).size > 0);
                    if (persistent || attempts === 1)
                        throw Object.assign(Error('synthetic unlink fault'), { code: 'EIO' });
                }
                return Reflect.apply(original, this, [file, ...rest]);
            };
            const host = await NativeCaptureHost.open(
                profile,
                { profileOwned: true },
                async () => destination,
            );
            const uid = 'd3c30000-0000-4000-8000-000000000020';
            const owner = {};
            try {
                const r = await host.dispatch(
                    {
                        op: 'export-controlled',
                        format: 'json',
                        scope: { ids: [record.id] },
                        id: uid,
                    },
                    owner,
                );
                assert.deepEqual(r, {
                    ok: true,
                    value: { saved: true, cleanup: persistent ? 'pending' : 'complete' },
                });
                assert.equal(attempts, 2);
                const final = await fs.readFile(destination);
                const report = JSON.parse(final.toString('utf8')).captures[0];
                assert.equal(report.capture.id, record.id);
                assert.deepEqual(
                    Buffer.concat(
                        report.rawObservations.map((f: { base64: string }) =>
                            Buffer.from(f.base64, 'base64'),
                        ),
                    ),
                    bytes,
                );
                const rejected = await host.dispatch({ op: 'cancel-export', id: uid }, owner);
                assert.equal(rejected.ok, false);
                assert.deepEqual(await fs.readFile(destination), final);
                const leftovers = (await fs.readdir(root)).filter((x) =>
                    x.startsWith('.diagnostic-hub-export-'),
                );
                assert.equal(leftovers.length, persistent ? 1 : 0);
            } finally {
                physicalFS.promises.unlink = original;
                await host.shutdown();
                await fs.rm(root, { recursive: true, force: true });
            }
        },
    );
}
