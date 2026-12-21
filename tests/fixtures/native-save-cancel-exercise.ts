import { expect, type Locator, type Page } from '@playwright/test';
import { nativeSaveCancelNotice, verifyNativeResultsCancel, type CancelSaveSnapshot } from './native-save-cancel-contract';

export type PrivateNativeSaveCancellation = {
    snapshot(): Promise<CancelSaveSnapshot>;
    prepareHeldReadCancellation(): Promise<void>;
    readReached(): Promise<boolean>;
    cancelReached(): Promise<boolean>;
    releaseAndResumeSyntheticRead(): Promise<void>;
    releaseIfStillHeld(): Promise<void>;
};
export async function exerciseNativeResultsCancel(
    page: Page,
    view: Locator,
    fault: PrivateNativeSaveCancellation,
) {
    await page.waitForURL('app://bundle/index.html', { timeout: 10000 });
    const control = view.getByRole('button', { name: 'Download QA results', exact: true });
    const cancel = view.getByRole('button', { name: 'Cancel export', exact: true });
    await view.getByLabel('Export format', { exact: true }).selectOption('json');
    await view.getByLabel('Export scope', { exact: true }).selectOption('selected');
    await expect(control).toBeEnabled();
    const before = await fault.snapshot();
    let downloads = 0;
    const download = () => { downloads++; };
    page.on('download', download);
    try {
        await fault.prepareHeldReadCancellation();
        await control.click();
        await expect.poll(() => fault.readReached(), { timeout: 10000 }).toBe(true);
        await expect(control).toBeDisabled();
        const held = await fault.snapshot();
        await expect(cancel).toBeEnabled();
        await cancel.click();
        await expect.poll(() => fault.cancelReached(), { timeout: 10000 }).toBe(true);
        await expect(control).toBeDisabled();
        await expect(cancel).toBeDisabled();
        const cancelling = await fault.snapshot();
        await fault.releaseAndResumeSyntheticRead();
        const notice = view.getByRole('status').filter({ hasText: nativeSaveCancelNotice });
        await expect(notice).toBeVisible();
        await expect(cancel).toHaveCount(0);
        await expect(control).toBeEnabled();
        const after = await fault.snapshot();
        expect(downloads).toBe(0);
        return verifyNativeResultsCancel(before, held, cancelling, after, {
            notice: (await notice.textContent()) ?? '',
            downloadEnabled: await control.isEnabled(),
            cancelPresent: (await cancel.count()) !== 0,
        });
    } finally {
        page.off('download', download);
        await fault.releaseIfStillHeld();
    }
}
