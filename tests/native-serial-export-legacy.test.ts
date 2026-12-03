import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { NativeCaptureHost } from '../electron/capture-host';
import { CaptureWriter } from '../shared/capture-writer';
import { NativeCaptureRepository } from '../src/features/automation/capture/native-repository';

test('legacy native export preserves boolean results, omitted scope and exact report data', async (t) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hub-legacy-capture-export-'));
    const profile = path.join(root, 'profile');
    await fs.mkdir(profile);
    const file = path.join(root, 'legacy.json');
    let selected: string | null = null;
    const host = await NativeCaptureHost.open(
        profile,
        { profileOwned: true },
        async () => selected,
    );
    t.after(async () => {
        try {
            await host.shutdown();
        } finally {
            await fs.rm(root, { recursive: true, force: true });
        }
    });

    const send = (request: unknown) => host.dispatch(request);
    const store = await NativeCaptureRepository.open(send);
    const stamp = '2026-12-03T00:00:00.000Z';
    const data = Buffer.from('known legacy serial bytes\r\n');
    const writer = await CaptureWriter.begin(store, {
        transport: 'serial',
        receiveTimeSource: 'local-client',
        runId: 'legacy',
        stepId: 'single',
        name: 'Synthetic legacy capture',
        command: 'fixture',
        startedAt: stamp,
    });
    await writer.append(data, stamp, 'serial');
    const record = await writer.finish('prompt-observed');
    const request = { op: 'export', format: 'json' };
    assert.deepEqual(await send(request), { ok: true, value: false });
    assert.deepEqual(await fs.readdir(root), ['profile']);

    selected = file;
    assert.deepEqual(await send(request), { ok: true, value: true });
    const output = await fs.readFile(file);
    const { captures } = JSON.parse(output.toString('utf8'));
    assert.equal(captures.length, 1);
    assert.equal(captures[0].capture.id, record.id);
    assert.deepEqual(
        Buffer.concat(
            captures[0].rawObservations.map((frame: { base64: string }) =>
                Buffer.from(frame.base64, 'base64'),
            ),
        ),
        data,
    );

    const otherFile = path.join(root, 'other.json');
    await fs.symlink(file, otherFile);
    selected = otherFile;
    assert.equal((await send(request)).ok, false);
    assert.equal(await fs.readlink(otherFile), file);
    assert.deepEqual(await fs.readFile(file), output);
    assert.deepEqual((await fs.readdir(root)).sort(), ['legacy.json', 'other.json', 'profile']);
});
