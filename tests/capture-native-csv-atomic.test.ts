import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
    CaptureExportCancelled,
    NativeCaptureStore,
    saveCaptureExport,
} from '../electron/capture-store';
import { streamCaptureReport } from '../shared/capture-report';
import { CaptureWriter } from '../shared/capture-writer';

test('atomic CSV visits raw evidence once without changing bytes or publishing an interrupted export', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hub-native-csv-'));
    const target = path.join(root, 'fixture.csv');
    const stamp = '2026-10-15T00:00:00.000Z';
    const store = await NativeCaptureStore.open(root, { profileOwned: true });
    try {
        const writer = await CaptureWriter.begin(store, {
            transport: 'serial',
            receiveTimeSource: 'local-client',
            runId: 'csv-run',
            stepId: 'one',
            name: '+mixed, "text"',
            command: '=fixture',
            startedAt: stamp,
        });
        const raw = new Uint8Array(65536);
        for (let i = 0; i < raw.length; i++) raw[i] = i % 251;
        await writer.append(raw, stamp, 'serial');
        await writer.append(Uint8Array.of(13, 10, 255), stamp, 'serial');
        const capture = await writer.finish('prompt-observed');
        let reads = 0;
        const read = store.read.bind(store);
        store.read = (id: string) => {
            reads++;
            return read(id);
        };
        const published = await saveCaptureExport(target, streamCaptureReport(store, 'csv'));
        assert.equal(published, true);
        assert.equal(reads, 2);
        const expected = await fs.readFile(target);
        reads = 0;
        const atomic = (progress?: () => void) =>
            streamCaptureReport(store, 'csv', {}, undefined, progress, 'atomic-file');
        assert.equal(await saveCaptureExport(target, atomic(), true), true);
        assert.equal(reads, 1);
        assert.deepEqual(await fs.readFile(target), expected);

        const controller = new AbortController();
        async function* stopAfterRow() {
            let chunks = 0;
            for await (const chunk of atomic()) {
                yield chunk;
                if (++chunks === 2) controller.abort();
            }
        }
        await assert.rejects(
            saveCaptureExport(target, stopAfterRow(), true, controller.signal),
            CaptureExportCancelled,
        );
        assert.deepEqual(await fs.readFile(target), expected);

        const journal = path.join(root, 'captures-v1', capture.id, 'raw.jsonl');
        const lines = (await fs.readFile(journal, 'utf8')).trimEnd().split('\n');
        assert.ok(lines.length > 1);
        const last = JSON.parse(lines.at(-1)!);
        last.bytes = 'AAA=';
        lines[lines.length - 1] = JSON.stringify(last);
        await fs.writeFile(journal, lines.join('\n') + '\n');
        await assert.rejects(
            saveCaptureExport(target, atomic(), true),
            /checksum|integrity|missing|mismatch|length/i,
        );
        assert.deepEqual(await fs.readFile(target), expected);
        assert.ok(!(await fs.readdir(root)).some((n) => n.startsWith('.diagnostic-hub-export-')));
    } finally {
        try {
            await store.close();
        } finally {
            await fs.rm(root, { recursive: true, force: true });
        }
    }
});
