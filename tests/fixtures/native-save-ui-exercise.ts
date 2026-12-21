import { expect, type Locator, type Page } from '@playwright/test';
import {
    assertNativeResultsSaveFailure, nativeSaveRendererError, type NativeSaveSnapshot,
} from './native-save-ui-contract';

export type PrivateNativeSaveFault = {
    snapshot(): Promise<NativeSaveSnapshot>;
    prepareHeldReadFailure(): Promise<void>;
    readReached(): Promise<boolean>;
    releaseAndFailSyntheticRead(): Promise<void>;
    releaseIfStillHeld(): Promise<void>;
};

export async function exerciseNativeResultsSaveFailure(
    page: Page,
    view: Locator,
    fault: PrivateNativeSaveFault,
) {
    await page.waitForURL('app://bundle/index.html', { timeout: 10000 });
    const control = view.getByRole('button', { name: 'Download QA results', exact: true });
    const format = view.getByLabel('Export format', { exact: true });
    const selectedScope = view.getByLabel('Export scope', { exact: true });
    await format.selectOption('json');
    await selectedScope.selectOption('selected');
    await expect(control).toBeEnabled();
    const before = await fault.snapshot();
    let browserDownloads = 0;
    const onDownload = () => { browserDownloads++; };
    page.on('download', onDownload);
    try {
        await fault.prepareHeldReadFailure();
        await control.click();
        await expect.poll(() => fault.readReached(), { timeout: 10000 }).toBe(true);
        await expect(control).toBeDisabled();
        const held = await fault.snapshot();
        await fault.releaseAndFailSyntheticRead();
        const alert = view.getByRole('alert').filter({ hasText: nativeSaveRendererError });
        await expect(alert).toBeVisible();
        await expect(control).toBeEnabled();
        await expect.poll(async () => {
            const state = await fault.snapshot();
            return state.router === 'idle' && state.host === 'idle' && state.writerOwners === 0;
        }, { timeout: 10000 }).toBe(true);
        const after = await fault.snapshot();
        expect(browserDownloads).toBe(0);
        return assertNativeResultsSaveFailure(before, held, after, {
            accessiblyAnnounced: true,
            message: (await alert.textContent()) ?? '',
            downloadEnabled: await control.isEnabled(),
        });
    } finally {
        page.off('download', onDownload);
        // This may release only the exact fixture's held request; never force reset custody.
        await fault.releaseIfStillHeld();
    }
}
