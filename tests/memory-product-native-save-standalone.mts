import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { createProductNative } from './fixtures/memory-product-frozen-save-host';
import { exerciseProductSerial } from './fixtures/memory-product-ui';
import { inspectProductResultsReport, type ResultsCapture } from './fixtures/memory-product-results-ui';
import { serialExpectation } from './fixtures/memory-product-aggregate-contract';

const root = process.env.HUB_PRODUCT_EVIDENCE;
assert.ok(root && path.isAbsolute(root) && root === await fs.realpath(root));
const info = await fs.lstat(root);
assert.ok(info.isDirectory() && info.uid === process.getuid?.() && (info.mode & 0o777) === 0o700);
assert.deepEqual(await fs.readdir(root), []);
for (const key of ['DIAGNOSTIC_HUB_SETUP_READBACK', 'DIAGNOSTIC_HUB_SETUP_QUIT'])
    assert.ok(!Object.hasOwn(process.env, key), 'Unexpected installer channel');
const timeline = path.join(root, 'timeline.jsonl');
await fs.writeFile(timeline, '', { flag: 'wx', mode: 0o600 });
const emit = async (stage: string, data: unknown) =>
    fs.appendFile(timeline, JSON.stringify({ stage, data }) + '\n');
const host = await createProductNative({ profile: path.join(root, 'profile'), gcMode: 'normal', emit });
try {
    const { page, application } = host;
    const tail = 'native-save-refusal-only', ordinal = 731001, size = 48;
    await page.evaluate((tail) => window.memoryProduct.serial.configure({ tail }), tail);
    const produced = await exerciseProductSerial(page, { ordinal, payloadBytes: size, viewer: false });
    const rows = [...produced.catalog].sort((a,b)=>a.sequence-b.sequence);
    assert.equal(rows.length, 2);
    const first = rows[0];
    assert.equal(first.command, 'product-qualification-' + ordinal);
    const expected: ResultsCapture = {
        ...first, state: 'complete', completion: 'prompt-observed', exitCode: null,
        streams: {serial:serialExpectation(size,tail)}, readableOutput:serialExpectation(size,tail),
    };
    await page.getByRole('button', { name: 'Automation', exact: true }).click();
    const flow = page.getByRole('region', { name:'Automation',exact:true });
    await flow.getByRole('navigation',{name:'Automation setup steps'}).getByRole('button',{name:/Connection/}).click();
    await flow.getByLabel('Automation transport',{exact:true}).selectOption('serial');
    const view = flow.locator('[aria-label="Stored Serial captures"]');
    await expect(view).toBeVisible();
    const capture = view.locator('tr[data-capture-id]').filter({has:page.getByRole('checkbox')});
    const visibleIds=async()=>capture.evaluateAll(rows=>rows.map(row=>row.getAttribute('data-capture-id')).sort());
    const ids=rows.map(row=>row.id).sort();
    await expect.poll(visibleIds).toEqual(ids);
    assert.match(first.id,/^[a-zA-Z0-9-]+$/);
    await view.locator('tr[data-capture-id="'+first.id+'"] input[type=checkbox]').check();
    await view.getByLabel('Export scope',{exact:true}).selectOption('selected');
    await view.getByLabel('Export format',{exact:true}).selectOption('json');
    const save=view.getByRole('button',{name:'Download QA results',exact:true});
    const storageOwners=async()=>application.evaluate(()=>{
        const x=(globalThis as any).__memoryNativeQualification.snapshot().capture?.owners;
        if (!x) throw Error('Native capture owners unavailable');
        return [x.export,x.pin,x.reader];
    });
    await expect.poll(storageOwners).toEqual([0,0,0]);
    const directory=path.join(root,'native-downloads','invalid-destination');
    await fs.mkdir(directory,{mode:0o700});
    const marker=path.join(directory,'sentinel'), data=Buffer.from('private synthetic marker');
    await fs.writeFile(marker,data,{flag:'wx',mode:0o600});
    const before=await fs.readdir(path.dirname(directory));
    await application.evaluate((_e, dest)=>(globalThis as any).__memoryNativeQualification.prepareReport(dest),directory);
    await save.click();
    await expect(view.getByText('Export destination already exists or is not a regular unlinked file.',{exact:true})).toBeVisible();
    await expect(view.getByText('Export did not complete; stored captures are retained.',{exact:true})).toBeVisible();
    await expect(save).toBeEnabled();
    await expect.poll(storageOwners).toEqual([0,0,0]);
    const refusal=await application.evaluate(()=>(globalThis as any).__memoryNativeQualification.finishReport());
    assert.equal(refusal.file,directory); assert.equal(refusal.invoked,true); assert.equal(refusal.format,'json');
    assert.deepEqual(await fs.readFile(marker),data);
    assert.deepEqual(await fs.readdir(directory),['sentinel']);
    assert.deepEqual(await fs.readdir(path.dirname(directory)),before);
    await expect.poll(visibleIds).toEqual(ids);
    const bytes=await host.reportDownload('json',()=>save.click());
    assert.ok(bytes.length>0 && bytes.length <= 2*1024*1024);
    inspectProductResultsReport('json',bytes,[expected]);
    await expect(view.getByText('Export saved.',{exact:true})).toBeVisible();
    await expect.poll(storageOwners).toEqual([0,0,0]);
    await emit('native-save-refused-and-recovered',{captures:2,releaseQualification:false});
} finally {
    await host.close();
    await host.assertExited();
}
await emit('native-save-diagnostic-complete',{fullMemoryQualification:false});
