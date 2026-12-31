import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { expect, type Page } from '@playwright/test';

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

export async function clearStagedCaptures(page: Page) {
    const results = page.locator('[aria-label="Stored SSH captures"]');
    await results.getByRole('button', { name: 'Clear retained results' }).click();
    await results
        .getByRole('group', { name: 'Confirm stored capture deletion' })
        .getByRole('button', { name: 'Delete all stored SSH captures' })
        .click();
    await expect(
        results.getByRole('row').filter({ hasText: 'Stored Automation capture' }),
    ).toHaveCount(0);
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
