import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { type Page } from '@playwright/test';

export async function stagedAssetHash(file: string) {
    const sha256 = createHash('sha256');
    let bytes = 0;
    for await (const chunk of createReadStream(file)) {
        bytes += chunk.length;
        assert.ok(bytes <= 512 * 1024 ** 2);
        sha256.update(chunk);
    }
    assert.ok(bytes > 0);
    return { bytes, sha256: sha256.digest('hex') };
}

export async function readBrowserDownload(page: Page, action: () => Promise<void>) {
    const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 15000 }),
        action(),
    ]);
    try {
        const stream = await download.createReadStream();
        assert.ok(stream);
        const chunks: Buffer[] = [];
        let bytes = 0;
        for await (const chunk of stream) {
            chunks.push(chunk);
            bytes += chunk.length;
            assert.ok(bytes <= 16 * 1024 ** 2);
        }
        assert.ok(bytes > 0);
        return Buffer.concat(chunks, bytes);
    } finally {
        await download.delete();
    }
}
