/** Hosted-only synthetic one-capture seed. No UI, hardware, or product process. */
import assert from 'node:assert/strict';
import path from 'node:path';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import { NativeCaptureStore } from '../../electron/capture-store';
import { CaptureWriter } from '../../shared/capture-writer';
import { streamCaptureReport } from '../../shared/capture-report';

const stamp = '2026-12-22T12:00:00.000Z';
const raw = Buffer.from('hub-native-prewrite-cancel-fixture\n');
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
let phase = 'admission';
const CAP = 65536;
const directory = async (name: string) => {
    const st = await fs.lstat(name, { bigint: true });
    assert.ok(st.isDirectory() && !st.isSymbolicLink() && st.uid === BigInt(process.getuid!()));
    assert.equal(st.mode & 0o777n, 0o700n);
    assert.equal(await fs.realpath(name), name);
};
async function run() {
    assert.equal(process.platform, 'linux');
    assert.equal(process.arch, 'x64');
    assert.equal(process.version, 'v24.22.0');
    assert.equal(process.versions.electron, undefined);
    assert.equal(process.getuid!(), process.geteuid!());
    assert.ok(process.getuid!() > 0);
    assert.equal(process.umask(), 0o077);
    assert.equal(process.argv.length, 3);
    const root = process.argv[2];
    assert.ok(path.isAbsolute(root) && path.resolve(root) === root);
    const profile = path.join(root, 'seed'), control = path.join(root, 'control');
    await directory(root);
    await directory(profile);
    await directory(control);
    assert.deepEqual(await fs.readdir(profile), []);
    assert.deepEqual(await fs.readdir(control), []);
    assert.equal(raw.length, 35);
    phase = 'store';
    const store = await NativeCaptureStore.open(profile, { profileOwned: true });
    let bytes = 0;
    const chunks: Buffer[] = [];
    try {
        assert.equal(store.recoveryFailure, undefined);
        phase = 'write';
        const writer = await CaptureWriter.begin(store, {
            transport: 'serial',
            receiveTimeSource: 'local-client',
            runId: 'packaged-cancel-fixture',
            stepId: 'report',
            name: 'Packaged cancel fixture',
            command: 'fixture only (not executed)',
            startedAt: stamp,
        });
        await writer.append(raw, stamp, 'serial');
        const capture = await writer.finish('prompt-observed');
        assert.match(capture.id, uuid);
        assert.equal(capture.id, writer.id);
        assert.equal(capture.sequence, 1);
        assert.equal(capture.state, 'complete');
        assert.equal(capture.committedBytes, 35);
        assert.equal(capture.committedFrames, 1);
        assert.equal(capture.observations, 1);
        assert.equal(capture.observedBytes, 35);
        assert.equal(capture.pendingObservation, null);
        phase = 'report';
        for await (const chunk of streamCaptureReport(store, 'json', {
            ids: [capture.id], title: 'Selected Serial captures',
        })) {
            bytes += chunk.byteLength;
            assert.ok(bytes <= CAP);
            chunks.push(Buffer.from(chunk));
        }
        assert.ok(bytes > 0);
        assert.equal(store.recoveryFailure, undefined);
    } finally {
        phase = 'store-close';
        await store.close();
    }
    phase = 'private-report';
    const report = path.join(control, 'expected-report.json');
    const handle = await fs.open(report, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try {
        const value = Buffer.concat(chunks, bytes);
        await handle.writeFile(value);
        await handle.sync();
        assert.equal((await handle.stat()).size, bytes);
    } finally {
        await handle.close();
    }
    phase = 'complete';
    process.stdout.write('HUB_SYNTHETIC_SEED_CHILD_OK\n');
}
run().catch(() => {
    process.stderr.write('HUB_SYNTHETIC_SEED_CHILD_REFUSED phase=' + phase + '\n');
    process.exitCode = 1;
});
