import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import type {createProductNative} from './memory-product-native-host';
import {inspectProductResultsReport,resetFilters,resultsView,type ResultsCapture} from './memory-product-results-ui';

export async function nativeReadCancelCycle(active:Awaited<ReturnType<typeof createProductNative>>,capture:ResultsCapture) {
    assert.match(capture.id,/^[0-9a-f-]{36}$/);
    assert.equal(capture.transport,'serial');
    assert.equal(capture.state,'complete');
    const view=await resultsView(active.page,'serial');
    await resetFilters(view);
    const clear=view.getByRole('button',{name:'Clear selection',exact:true});
    if(await clear.isEnabled())await clear.click();
    const row=view.locator('.automation-results[aria-busy="false"] tr[data-capture-id="'+capture.id+'"]');
    await expect(row).toHaveCount(1);
    await row.locator('input[type=checkbox]').check();
    await view.getByLabel('Export scope',{exact:true}).selectOption('selected');
    const button=view.getByRole('button',{name:'Download QA results',exact:true});
    const started=performance.now();
    const privateOwnedCounts=()=>active.application.evaluate(()=>{
        const native=(globalThis as any).__memoryProductCapture;
        if(!native||!Number.isInteger(native.ownedPending)||!Number.isInteger(native.ownedCancelPending))
            throw Error('Native owned export calls cannot be observed.');
        return [native.ownedPending,native.ownedCancelPending];
    });
    await expect.poll(privateOwnedCounts).toEqual([0,0]);
        await active.reportRefusal('json',async()=>{
            await active.readFault.arm('hold');
            let released=false;
            try{
                await button.click();
                await expect.poll(async()=>(await active.readFault.status()).entered).toBe(true);
                await expect.poll(privateOwnedCounts).toEqual([1,0]);
                const cancel=view.getByRole('button',{name:'Cancel export',exact:true});
                await expect(cancel).toBeVisible();
                await cancel.click();
                await expect.poll(privateOwnedCounts).toEqual([1,1]);
                await expect(button).toBeDisabled();
                assert.equal((await active.readFault.status()).released,false);
                await active.readFault.release();
                released=true;
                await expect(view.getByText('Export cancelled.',{exact:true})).toBeVisible();
                await expect(button).toBeEnabled();
                await expect(cancel).toHaveCount(0);
                await expect.poll(privateOwnedCounts).toEqual([0,0]);
                const s=await active.readFault.snapshot();
                for(const name of ['export','reader','pin'])assert.equal(s.capture?.owners[name],0);
                await active.consumeFailedDownloads();
            } finally {
                const status=await active.readFault.status();
                if(!released&&status.entered&&!status.released)await active.readFault.release();
                await active.readFault.clear();
            }
        });
    await expect(row).toHaveCount(1);
    const bytes=await active.reportDownload('json',async()=>{
        await button.click();
        await expect(view.getByText('Export saved.',{exact:true})).toBeVisible();
        await expect.poll(privateOwnedCounts).toEqual([0,0]);
    });
    const result=inspectProductResultsReport('json',bytes,[capture]);
    assert.equal(result.identityAttested,true);
    assert.deepEqual(result.captureIds,[capture.id]);
    const clean=await active.readFault.snapshot();
    for(const key of ['export','reader','pin'])assert.equal(clean.capture?.owners[key],0);
    if(await clear.isEnabled())await clear.click();
    return {cancelJoined:true,exactCapture:true,elapsedMs:Math.ceil(performance.now()-started),qualification:false};
}
