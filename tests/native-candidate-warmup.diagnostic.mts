import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {expect} from '@playwright/test';
import {createProductNative} from './fixtures/memory-product-native-host';
import {exerciseProductSerial} from './fixtures/memory-product-ui';

assert.equal(process.platform,'darwin');assert.equal(process.arch,'arm64');
assert.equal(process.env.HUB_PRIVATE_CANDIDATE_NATIVE_RUN,'1');
const runner=await fs.realpath(process.env.RUNNER_TEMP??'');
const root=await fs.realpath(process.env.HUB_PRIVATE_CANDIDATE_WARMUP??'');
assert.equal(path.dirname(root),runner);
assert.match(path.basename(root),/^\.hub-candidate-warmup-[a-zA-Z0-9]+$/);
const profile=path.join(root,'profile');
const marks=new Set<string>();
const host=await createProductNative({profile,gcMode:'normal',coldStart:true,
    workDeadlineMs:Number(process.hrtime.bigint()/1000000n)+180000,
    emit:async(stage)=>{marks.add(stage);console.log('Candidate stage: '+stage)},
});
let failure:unknown;
try{
    const page=host.page;
    await page.evaluate(()=>window.memoryProduct.coldBaselineBeforeFirstMount());
    await page.evaluate(()=>window.memoryProduct.mount());
    const run=await exerciseProductSerial(page,{ordinal:200001,payloadBytes:32768,viewer:false});
    assert.ok(run.coverage.includes('run-success')&&run.coverage.includes('same-generation-rearm')&&
        run.coverage.includes('connect-disconnect'));
    const row=run.catalog.find(r=>r.command==='product-qualification-200001');
    assert.ok(row&&row.state==='complete');
    const flow=page.getByRole('region',{name:'Automation',exact:true});
    await flow.getByRole('navigation',{name:'Automation setup steps'}).getByRole('button',{name:/Connection/}).click();
    const view=flow.locator('[aria-label="Stored Serial captures"]');
    await expect(view).toBeVisible();
    await view.getByRole('button',{name:'Refresh stored results',exact:true}).click();
    const selected=view.locator('tr[data-capture-id="'+row.id+'"] input[type=checkbox]');
    await expect(selected).toBeVisible();await selected.check();
    await view.getByLabel('Export scope',{exact:true}).selectOption('selected');
    await view.getByLabel('Export format',{exact:true}).selectOption('json');
    const saved=await host.reportWarmupSelectedJson(async()=>{
        await view.getByRole('button',{name:'Download QA results',exact:true}).click();
        await expect(view.getByRole('button',{name:'Download QA results',exact:true})).toBeEnabled();
    });
    assert.deepEqual(JSON.parse(saved.bytes.toString('utf8')).captures.map((v:{capture:{id:string}})=>v.capture.id),[row.id]);
    await host.recheckWarmupSelectedJson(saved.witness);
    const snapshot=await host.readFault.snapshot();
    assert.ok(snapshot.capture&&snapshot.capture.services.storeOpen);
    assert.ok(Object.values(snapshot.capture.owners).every(count=>count===0));
    await page.evaluate(()=>window.memoryProduct.joinAggregatePageOperations());
}catch(error){failure=error;}
try{await host.close();await host.assertExited();}
catch(error){if(failure)throw new AggregateError([failure,error],'Candidate diagnostic and shutdown failed.');throw error;}
if(failure)throw failure;
assert.ok(marks.has('actual-native-product')&&marks.has('actual-native-results-file')&&marks.has('native-will-quit'));
console.log('HUB_CANDIDATE_NATIVE_WARMUP_DIAGNOSTIC_PASSED');
