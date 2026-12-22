import assert from 'node:assert/strict';
import { expect, type Locator, type Page } from '@playwright/test';
import { verifyNativeAggregateExport, type NativeExportObservation } from './native-aggregate-export-observation';

export type ExportDiagnosticOutcome = 'cancelled' | 'read-failure';
export interface NativeExportWorkloadPort {
    snapshot(): Promise<NativeExportObservation>;
    arm(outcome: ExportDiagnosticOutcome): Promise<void>;
    readReached(): Promise<boolean>;
    cancelReached(): Promise<boolean>;
    release(): Promise<void>;
    /** Must release only this synthetic hold and check retirement before reuse. */
    finish(): Promise<void>;
}

/** Actual renderer controls and independently bound private main; no release evidence is issued. */
export async function exerciseNativeAggregateExport(page: Page, view: Locator,
    outcome: ExportDiagnosticOutcome, native: NativeExportWorkloadPort) {
    await page.waitForURL('app://bundle/index.html', {timeout:10000});
    const control = view.getByRole('button', {name:'Download QA results', exact:true});
    const cancel = view.getByRole('button', {name:'Cancel export', exact:true});
    await view.getByLabel('Export format', {exact:true}).selectOption('json');
    await view.getByLabel('Export scope', {exact:true}).selectOption('selected');
    await expect(control).toBeEnabled();
    const initial = await native.snapshot();
    let downloads = 0;
    const downloaded = () => { downloads++; };
    page.on('download', downloaded);
    let failed = false;
    try {
        await native.arm(outcome);
        await control.click();
        await expect.poll(native.readReached, {timeout:10000}).toBe(true);
        await expect(control).toBeDisabled();
        const previousNotice = view.getByRole('status').filter({hasText:'Export cancelled.'});
        const previousError = view.getByRole('alert').filter({hasText:'Native Results export did not complete.'});
        await expect(previousNotice).toHaveCount(0);
        await expect(previousError).toHaveCount(0);
        const held = await native.snapshot();
        let cancelling: NativeExportObservation | undefined;
        if (outcome === 'cancelled') {
            await expect(cancel).toBeEnabled();
            await cancel.click();
            await expect.poll(native.cancelReached, {timeout:10000}).toBe(true);
            await expect(cancel).toBeDisabled();
            cancelling = await native.snapshot();
        }
        await native.release();
        const message = outcome === 'cancelled' ? 'Export cancelled.' : 'Native Results export did not complete.';
        const notice = view.getByRole(outcome === 'cancelled' ? 'status' : 'alert').filter({hasText:message});
        await expect(notice).toBeVisible();
        await expect(control).toBeEnabled();
        await expect(cancel).toHaveCount(0);
        const final = await native.snapshot();
        const ui = { accessible: await notice.isVisible(), text: (await notice.textContent()) ?? '',
            downloadEnabled:await control.isEnabled(), cancelVisible:await cancel.isVisible() };
        assert.equal(downloads,0);
        const receipt = verifyNativeAggregateExport(outcome === 'cancelled'
            ? {outcome,before:initial,held,cancelling:cancelling!,after:final,ui}
            : {outcome,before:initial,held,after:final,ui});
        return receipt;
    } catch (error) {
        failed = true;
        try { await native.finish(); } catch (cleanup) {
            throw new AggregateError([error,cleanup], 'Native export check and cleanup both failed.');
        }
        throw error;
    } finally {
        page.off('download', downloaded);
        if (!failed) await native.finish();
    }
}
