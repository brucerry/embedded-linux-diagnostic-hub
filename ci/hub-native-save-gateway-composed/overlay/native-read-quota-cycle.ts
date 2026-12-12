import assert from 'node:assert/strict';
import {expect} from '@playwright/test';
import type {createProductNative} from './memory-product-native-host';
import {
    exerciseProductResultsReadFault, inspectProductResultsReport, resetFilters, resultsView,
    type ResultsCapture,
} from './memory-product-results-ui';
export async function nativeReadQuotaCycle(host:Awaited<ReturnType<typeof createProductNative>>, capture:ResultsCapture){
    assert.match(capture.id,/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    assert.equal(capture.transport,'serial'); assert.equal(capture.state,'complete');
    assert.equal(capture.streams?.serial?.bytes,capture.committedBytes);
    assert.match(capture.streams?.serial?.sha256??'',/^[0-9a-f]{64}$/);
    const page=host.page;
    const view=await resultsView(page,'serial');
    await resetFilters(view);
    const clear=view.getByRole('button',{name:'Clear selection',exact:true});
    if(await clear.isEnabled())await clear.click();
    const row=view.locator('.automation-results[aria-busy="false"] tr[data-capture-id="'+capture.id+'"]');
    await expect(row).toHaveCount(1);
    const checkbox=row.locator('input[type=checkbox]');
    await checkbox.check();
    await view.getByLabel('Export scope',{exact:true}).selectOption('selected');
    await host.reportRefusal('json',async()=>{
        const x=await exerciseProductResultsReadFault(page,view,host.readFault,'quota');
        assert.equal(x.actualStatus.entered,true);
        assert.equal(x.actualStatus.action,'quota');
        await host.consumeFailedDownloads();
        const s=await host.readFault.snapshot();
        for(const key of ['export','reader','pin'])assert.equal(s.capture?.owners[key],0);
    });
    await expect(row).toHaveCount(1);
    const bytes=await host.reportDownload('json',()=>view.getByRole('button',{name:'Download QA results',exact:true}).click());
    const verified=inspectProductResultsReport('json',bytes,[capture]);
    assert.equal(verified.identityAttested,true);
    assert.deepEqual(verified.captureIds,[capture.id]);
    if(await clear.isEnabled())await clear.click();
    return {failureJoined:true,retryBytes:verified.bytes,exactCapture:true,qualification:false};
}
