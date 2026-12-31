import assert from 'node:assert/strict';
import { expect, type Page, type Download } from '@playwright/test';
import type {} from './shipping-controls';

export async function browserExportControls(page: Page, id: string) {
    const view = page.locator('[aria-label="Stored Serial captures"]');
    await view.getByLabel('Export scope', { exact: true }).selectOption('selected');
    await view.getByLabel('Export format', { exact: true }).selectOption('json');
    const start = view.getByRole('button', { name: 'Download QA results', exact: true });
    const cancel = view.getByRole('button', { name: 'Cancel export', exact: true });
    const downloads: Download[] = [];
    const record = (d: Download) => downloads.push(d);
    const catalog = await page.evaluate(() => window.memoryProduct.catalog());
    const before = await page.evaluate((id) => window.memoryProduct.readSummary(id), id);
    assert.ok(before.bytes > 0 && before.crcAndBoundariesVerified);
    const locks = () => page.evaluate(() => window.shippingControls.locks());
    const free = async () =>
        expect.poll(locks, { timeout: 12000 }).toEqual({ held: [], pending: [] });
    await free();
    page.on('download', record);
    try {
        await page.evaluate((id) => window.shippingControls.holdNextRead(id), id);
        await start.click();
        await expect(cancel).toBeVisible();
        await page.waitForFunction(() => window.shippingControls.heldRead(), undefined, {
            timeout: 7000,
        });
        await expect
            .poll(
                async () => {
                    const { held } = await locks();
                    return (
                        held.some((v) => v.name === ':capture:' + id && v.mode === 'shared') &&
                        held.some((v) => v.name === ':catalog' && v.mode === 'shared')
                    );
                },
                { timeout: 5000 },
            )
            .toBe(true);
        const held = await locks();
        await cancel.click();
        await expect(start).toBeDisabled();
        await page.evaluate(() => window.shippingControls.releaseRead());
        await expect(view.getByRole('alert')).toContainText('Export cancelled.');
        await expect(start).toBeEnabled({ timeout: 12000 });
        await free();
        assert.deepEqual(await page.evaluate(() => window.memoryProduct.catalog()), catalog);
        await page.evaluate((id) => window.shippingControls.missingFrame(id, false), id);
        try {
            await start.click();
            await expect(view.getByRole('alert')).toContainText(
                /committed raw capture block is missing/i,
                { timeout: 15000 },
            );
            await expect(start).toBeEnabled({ timeout: 12000 });
            await free();
        } finally {
            await page.evaluate((id) => window.shippingControls.missingFrame(id, true), id);
        }
        assert.deepEqual(await page.evaluate(() => window.memoryProduct.catalog()), catalog);
        assert.deepEqual(
            await page.evaluate((id) => window.memoryProduct.readSummary(id), id),
            before,
        );
        for (const download of downloads)
            assert.ok(await download.failure(), 'Failed Results exports must never create a file.');
        await free();
        return {
            held,
            after: await locks(),
            verifiedBytes: before.bytes,
            failedDownloads: downloads.length,
            cancellation: 'pinned-read-cancelled',
            failure: 'missing-frame-rejected-and-restored',
        };
    } finally {
        page.off('download', record);
    }
}
