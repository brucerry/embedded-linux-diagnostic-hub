import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { NativeCaptureStore } from '../../electron/capture-store';
import type { CaptureRepository } from '../../shared/capture-store';
import { CaptureWriter } from '../../shared/capture-writer';

async function main() {
    assert.ok(
        process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === '--fixture'),
    );
    const root = await fs.realpath(process.env.RUNNER_TEMP!);
    const profile = await fs.mkdtemp(path.join(root, 'hub-native-store-timing-'));
    const stamp = '2026-12-13T00:00:00.000Z';
    const count = process.argv[2] === '--fixture' ? 12 : 2112;
    const block = Buffer.alloc(16384);
    let store: NativeCaptureStore | undefined;
    const appendMs: number[] = [],
        batchBytes: number[] = [];
    const now = () => performance.now();
    const elapsed = (start: number) => Math.round((now() - start) * 1000) / 1000;
    try {
        store = await NativeCaptureStore.open(profile, { profileOwned: true });
        const s = store;
        const measured = {
            begin: s.begin.bind(s),
            append: async (...args: Parameters<CaptureRepository['append']>) => {
                const start = now();
                const result = await s.append(...args);
                appendMs.push(elapsed(start));
                batchBytes.push(args[1].reduce((n, frame) => n + frame.bytes.byteLength, 0));
                return result;
            },
            seal: s.seal.bind(s),
            fail: s.fail.bind(s),
        } as CaptureRepository;
        const writer = await CaptureWriter.begin(measured, {
            transport: 'serial',
            receiveTimeSource: 'local-client',
            runId: 'fixture-run',
            stepId: 'step-one',
            name: 'Synthetic storage timing',
            command: 'printf fixture',
            startedAt: stamp,
        });
        const expected = crypto.createHash('sha256');
        const start = now();
        for (let i = 0; i < count; i++) {
            block.fill((i * 31) % 251);
            expected.update(block);
            await writer.append(block, stamp, 'serial');
        }
        await writer.flush();
        const appendWallMs = elapsed(start);
        const sealStart = now();
        const captured = await writer.finish('prompt-observed');
        const sealMs = elapsed(sealStart);
        const actual = crypto.createHash('sha256');
        let frames = 0,
            bytes = 0;
        const readStart = now();
        for await (const row of s.read(writer.id)) {
            if (row.type !== 'frame') continue;
            frames++;
            bytes += row.frame.bytes.byteLength;
            actual.update(row.frame.bytes);
        }
        const readMs = elapsed(readStart);
        const sha256 = actual.digest('hex');
        assert.equal(sha256, expected.digest('hex'));
        assert.equal(bytes, count * block.byteLength);
        assert.equal(captured.committedBytes, bytes);
        assert.equal(frames, count);
        assert.equal(
            batchBytes.reduce((a, b) => a + b, 0),
            bytes,
        );
        assert.ok(appendMs.length > 0 && appendMs.length <= count);
        const sorted = [...appendMs].sort((a, b) => a - b);
        console.log(
            JSON.stringify({
                kind: 'native-store-only-timing',
                frames,
                bytes,
                sha256,
                batches: appendMs.length,
                appendWallMs,
                storeAppendSumMs: Number(appendMs.reduce((a, b) => a + b, 0).toFixed(3)),
                storeAppendP95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
                sealMs,
                readMs,
                ipcAssessed: false,
                serialTransportAssessed: false,
                releaseQualification: false,
            }),
        );
    } finally {
        try {
            await store?.close();
        } finally {
            await fs.rm(profile, { recursive: true, force: true });
        }
    }
}
main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
