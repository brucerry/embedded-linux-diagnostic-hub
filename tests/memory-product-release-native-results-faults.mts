import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from '@playwright/test';
import { createProductNative } from './fixtures/memory-product-native-host';
import { connectProductSerial, disconnectProductSerial, runProductOnce, setProductCommand } from './fixtures/memory-product-ui';
import { serialExpectation } from './fixtures/memory-product-aggregate-contract';
import { exerciseProductResultsReadFault, inspectProductResultsReport, type ResultsCapture } from './fixtures/memory-product-results-ui';
import { assertReleaseSaveRetirement } from './fixtures/memory-product-release-save-verdict';

const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'hub-native-results-'));
const signal = AbortSignal.timeout(150_000);
const stages=new Set<string>();
const app=await createProductNative({sourceProfile:'release-1eacd58',profile:path.join(root,'desktop'),
    gcMode:'normal',signal,workDeadlineMs:Number(process.hrtime.bigint()/1000000n)+135_000,
    emit:async stage=>{stages.add(stage);}});
try {
    const page=app.page;
    assert.deepEqual(await page.evaluate(()=>window.memoryProduct.catalog()),[]);
    const command='release-results-negative',tail='distinct-results-tail',bytes=512;
    await page.evaluate(({tail,bytes})=>window.memoryProduct.serial.configure({tail,bytes,delayMs:0}),{tail,bytes});
    await connectProductSerial(page); await setProductCommand(page,command); await runProductOnce(page);
    await disconnectProductSerial(page);
    const rows=await page.evaluate(()=>window.memoryProduct.catalog());
    assert.equal(rows.length,1);
    const row=rows[0], expected=serialExpectation(bytes,tail);
    assert.equal(row.transport,'serial'); assert.equal(row.command,command);
    assert.equal(row.committedBytes,expected.bytes); assert.equal(row.state,'complete');
    const capture:ResultsCapture={...row,state:'complete',completion:'prompt-observed',exitCode:null,
        streams:{serial:expected},readableOutput:expected};
    await page.getByRole('button',{name:'Automation',exact:true}).click();
    const flow=page.getByRole('region',{name:'Automation',exact:true});
    await flow.getByRole('navigation',{name:'Automation setup steps'})
        .getByRole('button',{name:/Connection/}).click();
    const view=flow.locator('[aria-label="Stored Serial captures"]');
    await expect(view).toBeVisible();
    await expect(view.getByRole('button',{name:'Refresh stored results',exact:true})).toBeEnabled();
    const selected=view.locator('tr[data-capture-id="'+row.id+'"] input[type=checkbox]');
    await selected.check();
    await view.getByLabel('Export scope',{exact:true}).selectOption('selected');
    for (const fault of ['hold','quota'] as const) {
        const file=path.join(root,'native-downloads',fault+'.json');
        const marker=Buffer.from('original private destination');
        await fs.writeFile(file,marker,{flag:'wx',mode:0o600});
        const before=await fs.lstat(file);
        await app.application.evaluate((_e,file)=>
            (globalThis as any).__memoryNativeQualification.prepareReport(file),file);
        await exerciseProductResultsReadFault(page,view,app.readFault,fault);
        assertReleaseSaveRetirement((await app.snapshot()).saveRetirement);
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
        const retry=await app.reportDownload('json',()=>view.getByRole('button',{name:'Download QA results',exact:true}).click());
        inspectProductResultsReport('json',retry,[capture]);
        assert.deepEqual(await page.evaluate(()=>window.memoryProduct.catalog()),rows);
    }
    await page.evaluate(async()=>{window.memoryProduct.unmount();await window.memoryProduct.closeSerial();await window.memoryProduct.closeRepository();});
} finally {await app.close(); await app.assertExited();}
assert.ok(stages.has('native-actual-exit') && stages.has('native-will-quit'));
assert.deepEqual(app.errors(),[]);
await fs.rm(root,{recursive:true,force:true});
console.log(JSON.stringify({result:'native-results-faults-and-retry-verified'}));
