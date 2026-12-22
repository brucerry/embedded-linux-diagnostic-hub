import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { NativeCaptureStore } from '../../electron/capture-store.ts';
import { CaptureWriter } from '../../shared/capture-writer.ts';

const label = 'Private catalog memory fixture';
const stamp = '2026-12-22T00:00:00.000Z';
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const size = 32 * 1024;

export async function seedCatalogMemoryFixture(profile) {
    const bytes = Buffer.from(Array.from({ length: size }, (_, i) => (31 * i + 17) & 255));
    const catalog = await NativeCaptureStore.open(profile, { profileOwned: true });
    let id;
    try {
        const writer = await CaptureWriter.begin(catalog, {
            transport: 'serial',
            receiveTimeSource: 'local-client',
            runId: 'fixture',
            stepId: 'one',
            name: label,
            command: 'synthetic catalog memory bytes',
            startedAt: stamp,
        });
        await writer.append(bytes, stamp, 'serial');
        id = (await writer.finish('prompt-observed')).id;
    } finally {
        await catalog.close();
    }
    assert.match(id, /^[a-f0-9-]{36}$/);
    const captureRoot = path.join(profile, 'captures-v1');
    const indexes = async () =>
        (await readdir(captureRoot))
            .filter((name) => /^\.catalog-[a-f0-9-]{36}\.sqlite$/.test(name))
            .sort();
    const files = async () =>
        Promise.all(
            ['meta.json', 'raw.jsonl'].map(async (n) => {
                const file = path.join(captureRoot, id, n);
                const s = await lstat(file);
                assert.ok(s.isFile() && s.nlink === 1 && s.size <= 65536);
                return { name: n, bytes: s.size, sha256: digest(await readFile(file)) };
            }),
        );
    assert.deepEqual(await indexes(), []);
    return { id, indexes, files, initialFiles: await files(), rawSHA256: digest(bytes) };
}

// Runs in the real stock app's app:// renderer, through the shipped preload/IPC.
export async function readOwnedFixtureBytes({ id, size }) {
    const check = (pass) => {
        if (!pass) throw Error('Malformed stock capture reply');
    };
    const invoke = async (request) => {
        const reply = await globalThis.diagnosticHub.captureStorage(request);
        check(reply?.ok === true);
        return reply.value;
    };
    const open = await invoke({ op: 'read', id });
    check(typeof open?.handle === 'string' && /^[a-f0-9-]{36}$/.test(open.handle));
    let metadata = null,
        visited = 0,
        done = false;
    const out = [];
    try {
        for (let i = 0; i < 8 && !done; ++i) {
            const result = await invoke({ op: 'pull', handle: open.handle });
            check(
                Array.isArray(result?.events) &&
                    result.events.length <= 3 &&
                    typeof result.done === 'boolean',
            );
            for (const event of result.events) {
                if (event?.type === 'metadata') {
                    check(metadata === null && out.length === 0 && event.capture?.id === id);
                    metadata = event.capture;
                    continue;
                }
                const frame = event?.frame;
                check(metadata && event.type === 'frame' && frame?.bytes instanceof Uint8Array);
                check(
                    frame.stream === 'serial' &&
                        frame.offset === out.length &&
                        frame.totalBytes === size,
                );
                check(frame.bytes.byteLength > 0 && out.length + frame.bytes.byteLength <= size);
                for (const byte of frame.bytes) out.push(byte);
                visited++;
            }
            done = result.done;
        }
        check(done && visited > 0 && out.length === size);
        check(
            metadata?.state === 'complete' &&
                metadata.observedBytes === size &&
                metadata.committedBytes === size &&
                metadata.committedFrames === visited &&
                metadata.observations === 1 &&
                metadata.pendingObservation === null &&
                metadata.failure === null,
        );
    } finally {
        check((await invoke({ op: 'return', handle: open.handle })) === null);
    }
    return { bytes: out, frames: visited, returned: true };
}

export async function runStockCatalogRead(page, fixture) {
    await page.getByRole('button', { name: 'Automation', exact: true }).click({ timeout: 5000 });
    const flow = page.getByRole('region', { name: 'Automation', exact: true });
    await flow
        .getByRole('navigation', { name: 'Automation setup steps' })
        .getByRole('button', { name: /Connection/ })
        .click({ timeout: 5000 });
    await flow
        .getByLabel('Automation transport', { exact: true })
        .selectOption('serial', { timeout: 5000 });
    const view = flow.locator('[aria-label="Stored Serial captures"]');
    await view
        .getByRole('button', { name: 'Refresh stored results', exact: true })
        .click({ timeout: 5000 });
    await expect(view.locator('tr[data-capture-id="' + fixture.id + '"]')).toContainText(label, {
        timeout: 5000,
    });
    assert.equal(
        (await fixture.indexes()).length,
        1,
        'Packaged app did not own one live SQLite catalog',
    );
    const actual = await page.evaluate(readOwnedFixtureBytes, { id: fixture.id, size });
    assert.equal(actual.returned, true);
    assert.equal(actual.bytes.length, size);
    assert.equal(digest(Buffer.from(actual.bytes)), fixture.rawSHA256);
    assert.deepEqual(await fixture.files(), fixture.initialFiles);
    return {
        catalogRowId: fixture.id,
        seededSynthetic: true,
        bytes: size,
        rawSHA256: fixture.rawSHA256,
        frames: actual.frames,
        readerReturned: true,
        actualNativeReadIpc: true,
    };
}
