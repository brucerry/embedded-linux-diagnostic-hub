import assert from 'node:assert/strict';
import { expect, type Download, type ElectronApplication, type Locator, type Page } from '@playwright/test';

type PrivateMain = {
    arm(ids: readonly string[], heldId: string, mode: 'read-failure' | 'cancelled'): Promise<void>;
    readReached(): boolean;
    cancelReached(): boolean;
    release(): void;
    finish(): Promise<void>;
};
type Surface = {page: Page; view: Locator; application: ElectronApplication;
    selectedCaptureIds: readonly string[]};
const hook = '__hubPrivateSelectedWarmup';

/** One real Results read failure after the verified selected Save; no measured coverage. */
export function createSelectedReadFailureDriver(mode: 'read-failure' | 'cancelled' = 'read-failure') {
    let attempted = false;
    return async ({page,view,application,selectedCaptureIds}: Surface) => {
        assert.equal(attempted,false);
        attempted = true;
        assert.ok(selectedCaptureIds.length > 0);
        assert.equal(await application.firstWindow({timeout:10000}),page);
        await page.waitForURL('app://bundle/index.html',{timeout:10000});
        const save = view.getByRole('button',{name:'Download QA results',exact:true});
        const alert = view.getByRole(mode === 'cancelled' ? 'status' : 'alert').filter({
            hasText: mode === 'cancelled' ? 'Export cancelled.' : 'Native Results export did not complete.',
        });
        await expect(alert).toHaveCount(0);
        await expect(view.getByLabel('Export scope',{exact:true})).toHaveValue('selected');
        await view.getByLabel('Export format',{exact:true}).selectOption('json');
        await expect(save).toBeEnabled();
        const ids = [...selectedCaptureIds];
        await application.evaluate((_electron,{hook,ids,mode})=>{
            const bridge = (globalThis as typeof globalThis & Record<string,PrivateMain>)[hook];
            if (!bridge || typeof bridge.arm !== 'function' || typeof bridge.finish !== 'function')
                throw Error('Private selected export bridge not installed.');
            return bridge.arm(ids,ids[0],mode);
        },{hook,ids,mode});
        const browserDownloads: Download[] = [];
        const capture = (dl:Download) => browserDownloads.push(dl);
        page.on('download',capture);
        try {
            await save.click();
            await expect.poll(() => application.evaluate((_electron,key) =>
                (globalThis as typeof globalThis & Record<string,PrivateMain>)[key].readReached(),
            hook),{timeout:10000}).toBe(true);
            await expect(save).toBeDisabled();
            if (mode === 'cancelled') {
                const cancel=view.getByRole('button',{name:'Cancel export',exact:true});
                await expect(cancel).toBeEnabled();
                await cancel.click();
                await expect.poll(()=>application.evaluate((_electron,key)=>
                    (globalThis as typeof globalThis & Record<string,PrivateMain>)[key].cancelReached(),
                hook),{timeout:10000}).toBe(true);
                await expect(cancel).toBeDisabled();
            }
            await application.evaluate((_electron,key) =>
                (globalThis as typeof globalThis & Record<string,PrivateMain>)[key].release(),hook);
            await expect(alert).toBeVisible({timeout:10000});
            await expect(save).toBeEnabled();
            assert.equal(browserDownloads.length,0);
            await application.evaluate((_electron,key) =>
                (globalThis as typeof globalThis & Record<string,PrivateMain>)[key].finish(),hook);
            return Object.freeze({scope:mode === 'cancelled' ? 'native selected cancel diagnostic' : 'native selected read-failure diagnostic',
                selectedCount:ids.length, measuredCoverage:false as const, qualified:false as const});
        } finally {
            page.off('download',capture);
        }
    };
}
