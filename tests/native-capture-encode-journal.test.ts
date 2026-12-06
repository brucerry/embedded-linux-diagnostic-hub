import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { NativeCaptureStore } from '../electron/capture-store';
import { bytesBase64, CAPTURE_STORAGE, frameCrc } from '../shared/capture-store';

test('native journal encodes only the selected byte slice and matches canonical browser Base64', async () => {
    const profile = await mkdtemp(path.join(os.tmpdir(), 'hub-native-encoder-'));
    const at = '2026-12-07T00:00:00.000Z';
    const history: string[] = [];
    let store: NativeCaptureStore | undefined;
    try {
        store = await NativeCaptureStore.open(profile, { profileOwned: true });
        const capture = await store.begin({
            transport: 'serial',
            receiveTimeSource: 'local-client',
            runId: 'fixture-run',
            stepId: 'one',
            command: 'encoder fixture',
            name: 'encoder fixture',
            startedAt: at,
        });
        let committed = 0;
        const lengths = [1, 2, 3, CAPTURE_STORAGE.frameBytes - 1, CAPTURE_STORAGE.frameBytes];
        for (const [observation, length] of lengths.entries()) {
            const arena = Uint8Array.from({ length: length + 41 }, (_, i) => (i * 277 + 19) % 256);
            const bytes = arena.subarray(17, 17 + length);
            const f = {
                observation,
                receivedAt: at,
                stream: 'serial' as const,
                offset: 0,
                totalBytes: length,
                bytes,
                crc32: frameCrc(bytes),
            };
            history.push(JSON.stringify({ ...f, bytes: bytesBase64(bytes) }) + '\n');
            committed += length;
            assert.equal((await store.append(capture.id, [f])).committedBytes, committed);
        }
        assert.equal(
            (await store.seal(capture.id, committed, 'prompt-observed')).state,
            'complete',
        );
        await store.close();
        store = undefined;
        const journal = await readFile(
            path.join(profile, 'captures-v1', capture.id, 'raw.jsonl'),
            'utf8',
        );
        assert.equal(journal, history.join(''));
        store = await NativeCaptureStore.open(profile, { profileOwned: true });
        assert.equal((await store.page()).records[0].committedBytes, committed);
    } finally {
        await store?.close();
        await rm(profile, { recursive: true, force: true });
    }
});
