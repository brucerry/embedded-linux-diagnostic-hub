import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { NativeExportCancelled, saveCaptureExport } from '../electron/capture-store';

test('before-commit abort joins the stream and leaves an existing destination intact', async (t) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hub-test-cancel-destination-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const destination = path.join(dir, 'report.json');
    const old = Buffer.from('approved existing destination');
    await fs.writeFile(destination, old);
    const signaler = new AbortController();
    let joined = false;
    async function* source() {
        try {
            yield Buffer.from('partial content');
            assert.equal(
                (await fs.readdir(dir)).filter((x) => x.startsWith('.diagnostic-hub-export-'))
                    .length,
                1,
            );
            signaler.abort();
            yield Buffer.from('must never be written');
        } finally {
            joined = true;
        }
    }
    await assert.rejects(
        saveCaptureExport(destination, source(), true, signaler.signal),
        NativeExportCancelled,
    );
    assert.equal(joined, true);
    assert.deepEqual(await fs.readdir(dir), ['report.json']);
    assert.deepEqual(await fs.readFile(destination), old);
    async function* retry() {
        yield Buffer.from('exact retry');
    }
    await saveCaptureExport(destination, retry(), true);
    assert.deepEqual(await fs.readFile(destination), Buffer.from('exact retry'));
});

test('an abort does not overwrite an encoder error or leave a partial destination', async (t) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hub-test-write-error-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const destination = path.join(dir, 'report.json'),
        signaler = new AbortController();
    async function* source() {
        yield Buffer.from('partial content');
        signaler.abort();
        throw Error('fixture encoder error');
    }
    await assert.rejects(
        saveCaptureExport(destination, source(), true, signaler.signal),
        /fixture encoder error/,
    );
    assert.deepEqual(await fs.readdir(dir), []);
});
