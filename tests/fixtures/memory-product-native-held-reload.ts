import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import type { createProductNative } from './memory-product-native-host';
import { inspectProductResultsReport, type ResultsCapture } from './memory-product-results-ui';
import { assertReleaseSaveRetirement } from './memory-product-release-save-verdict';
import { assertNativeNavigationEpoch, assertNativeNavigationRetirement } from './memory-product-native-navigation-witness';

/** Native-only supplemental evidence. Never qualifies browser storage lifecycle. */
export async function exerciseNativeHeldReload(
    app: Awaited<ReturnType<typeof createProductNative>>,
    downloads: string,
    capture: ResultsCapture,
    mountAfterReload: () => Promise<void>,
) {
    assert.equal(capture.transport,'serial');
    const page=app.page;
    const rows=await page.evaluate(()=>window.memoryProduct.catalog());
    assert.ok(rows.some(row=>row.id===capture.id && row.state==='complete'));
    await page.getByRole('button',{name:'Automation',exact:true}).click();
    const flow=page.getByRole('region',{name:'Automation',exact:true});
    await flow.getByRole('navigation',{name:'Automation setup steps'})
        .getByRole('button',{name:/Connection/}).click();
    await flow.getByLabel('Automation transport',{exact:true}).selectOption('serial');
    const view=flow.locator('[aria-label="Stored Serial captures"]');
    await expect(view).toBeVisible();
    await expect(view.getByRole('button',{name:'Refresh stored results',exact:true})).toBeEnabled();
    const selected=view.locator('tr[data-capture-id="'+capture.id+'"] input[type=checkbox]');
    await selected.check();
    await view.getByLabel('Export scope',{exact:true}).selectOption('selected');
    const epoch=async () => app.application.evaluate(() =>
        (globalThis as any).__memoryNativeQualification.captureEpoch());
    const beforeEpoch=await epoch();
    const file=path.join(downloads,'reload-'+randomUUID()+'.json');
    const marker=Buffer.from('original private destination');
    await fs.writeFile(file,marker,{flag:'wx',mode:0o600});
    const before=await fs.lstat(file);
    await app.application.evaluate((_e,file)=>
        (globalThis as any).__memoryNativeQualification.prepareReport(file),file);
    await app.readFault.arm('hold');
    try {
        await view.getByLabel('Export format',{exact:true}).selectOption('json');
        await view.getByRole('button',{name:'Download QA results',exact:true}).click();
        await expect.poll(async()=>(await app.readFault.status()).entered).toBe(true);
        const held=await app.readFault.status();
        assert.equal(held.released,false);
        assert.equal(held.action,'hold');
        const reloaded=page.reload({waitUntil:'domcontentloaded',timeout:20000});
        void reloaded.catch(()=>{});
        const waitStart=Date.now();
        while ((await epoch()) === beforeEpoch) {
            assert.ok(Date.now()-waitStart < 10000, 'Native main did not observe navigation.');
            await new Promise(resolve=>setTimeout(resolve,20));
        }
        const afterEpoch=await epoch();
        assertNativeNavigationEpoch(beforeEpoch,afterEpoch);
        assert.equal((await app.readFault.status()).released,false);
        await app.readFault.release();
        await reloaded;
        await page.waitForFunction(()=>Boolean(window.memoryProduct && window.memoryProductLedger));
        const limit=Date.now()+10000;
        let joined:unknown;
        for (;;) {
            joined=(await app.snapshot()).saveRetirement;
            try { assertReleaseSaveRetirement(joined); break; } catch (error) {
                if (Date.now()>=limit) throw error;
                await new Promise(resolve=>setTimeout(resolve,20));
            }
        }
        const receipt=await app.application.evaluate(()=>
            (globalThis as any).__memoryNativeQualification.finishReport());
        assert.ok(receipt.invoked===true && receipt.file===file && receipt.format==='json');
        const fd=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
        try {
            const after=await fd.stat(), buffer=Buffer.alloc(marker.length+1);
            assert.ok(after.isFile() && after.nlink===1 && after.ino===before.ino && after.dev===before.dev &&
                after.size===marker.length && after.mtimeMs===before.mtimeMs && after.ctimeMs===before.ctimeMs);
            assert.equal((await fd.read(buffer,0,buffer.length,0)).bytesRead,marker.length);
            assert.deepEqual(buffer.subarray(0,marker.length),marker);
            assert.equal((await fs.lstat(file)).ino,before.ino);
        } finally {await fd.close();}
        const post=await page.evaluate(()=>window.memoryProduct.catalog());
        assertNativeNavigationRetirement({beforeEpoch,afterEpoch,heldReadObserved:held.entered,
            saveRetirement:joined,beforeCatalog:rows.map(r=>r.id),afterCatalog:post.map(r=>r.id)});
        assert.deepEqual(post,rows);
    } finally {
        const hook=await app.readFault.status();
        if (hook.entered && !hook.released) await app.readFault.release();
        await app.readFault.clear();
    }
    // The aggregate renderer deliberately starts unmounted after navigation.
    await mountAfterReload();
    await page.getByRole('button',{name:'Automation',exact:true}).click();
    await flow.getByRole('navigation',{name:'Automation setup steps'})
        .getByRole('button',{name:/Connection/}).click();
    await flow.getByLabel('Automation transport',{exact:true}).selectOption('serial');
    await expect(view).toBeVisible();
    await expect(view.getByRole('button',{name:'Refresh stored results',exact:true})).toBeEnabled();
    await view.locator('tr[data-capture-id="'+capture.id+'"] input[type=checkbox]').check();
    await view.getByLabel('Export scope',{exact:true}).selectOption('selected');
    await view.getByLabel('Export format',{exact:true}).selectOption('json');
    const retry=await app.reportDownload('json',()=>view.getByRole('button',{name:'Download QA results',exact:true}).click());
    inspectProductResultsReport('json',retry,[capture]);
    assert.deepEqual(await page.evaluate(()=>window.memoryProduct.catalog()),rows);
    await fs.unlink(file);
    return { scope:'native-held-export-reload-only', sealedCount: rows.length, retryVerified: true };
}
