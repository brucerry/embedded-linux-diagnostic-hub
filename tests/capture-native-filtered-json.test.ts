import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { NativeCaptureStore, saveCaptureExport } from '../electron/capture-store';
import { streamCaptureReport } from '../shared/capture-report';
import { CaptureWriter } from '../shared/capture-writer';

test('native filtered JSON searches each capture once and fails closed if none match', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hub-native-json-filter-'));
    const target = path.join(root, 'result.json');
    const store = await NativeCaptureStore.open(root, { profileOwned: true });
    const at = '2026-12-06T16:14:28.000Z';
    try {
        for (const output of ['pre␍fix tAiL', 'an unrelated capture', 'another tail']) {
            const writer = await CaptureWriter.begin(store, {
                transport: 'serial',
                receiveTimeSource: 'local-client',
                runId: 'one',
                stepId: 'one',
                name: 'Fixture',
                command: 'scan raw',
                startedAt: at,
            });
            await writer.append(new TextEncoder().encode(output), at, 'serial');
            await writer.finish('prompt-observed');
        }
        const original = store.read.bind(store);
        let reads = 0;
        store.read = (id: string) => {
            reads++;
            return original(id);
        };
        const old = streamCaptureReport(store, 'json', { filter: { query: 'TAIL' } });
        await saveCaptureExport(target, old);
        assert.equal(reads, 8); // 3 captures, 2 membership scans, 2 raw exports.
        const baseline = await fs.readFile(target);
        reads = 0;
        const atomic = (query: string) =>
            streamCaptureReport(
                store,
                'json',
                { filter: { query } },
                undefined,
                undefined,
                'atomic-file',
            );
        await saveCaptureExport(target, atomic('TAIL'), true);
        assert.equal(reads, 5);
        assert.deepEqual(await fs.readFile(target), baseline);
        await assert.rejects(
            saveCaptureExport(target, atomic('NEVER MATCHES'), true),
            /No stored captures match/,
        );
        assert.deepEqual(await fs.readFile(target), baseline);
        assert.ok(!(await fs.readdir(root)).some((n) => n.startsWith('.diagnostic-hub-export-')));
    } finally {
        try {
            await store.close();
        } finally {
            await fs.rm(root, { recursive: true, force: true });
        }
    }
});
