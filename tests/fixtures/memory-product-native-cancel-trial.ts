import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createProductNative} from './memory-product-native-host';
import {exerciseProductSerial} from './memory-product-ui';
import {serialExpectation} from './memory-product-aggregate-contract';
import {exerciseProductResults, type ResultsCapture} from './memory-product-results-ui';

async function trial() {
    assert.equal(process.platform,'linux');
    assert.equal(process.env.HUB_PRIVATE_NATIVE_CANCEL_TRIAL,'1');
    assert.match(process.env.DISPLAY ?? '', /^:\d+(?:\.\d+)?$/, 'A private X11 display is required.');
    const root = await fs.mkdtemp(path.join(os.tmpdir(),'hub-native-cancel-'));
    const cutoff = Number(process.hrtime.bigint() / 1000000n) + 170_000;
    const emit = async (stage:string) => { console.log('cancel-trial',stage); };
    let host: Awaited<ReturnType<typeof createProductNative>> | undefined;
    try {
        host = await createProductNative({
            profile:path.join(root,'profile'),gcMode:'normal',workDeadlineMs:cutoff,emit,
        });
        const {page}=host;
        const ordinal=820014, payloadBytes=128*1024, tail='native-cancel-trial';
        await page.evaluate(() => window.memoryProduct.mount());
        await page.evaluate((tail) => window.memoryProduct.serial.configure({tail}),tail);
        const serial=await exerciseProductSerial(page,{
            ordinal,payloadBytes,viewer:false,faults:false,nativeDownload:host.download,
        });
        await host.joinDedicatedWorkers();
        const primary=serial.catalog.filter((row)=>row.command==='product-qualification-'+ordinal)
            .sort((a,b)=>a.sequence-b.sequence)
            .map((row,index):ResultsCapture=>{
                const expected=serialExpectation(index===0?payloadBytes:64,tail);
                return {...row,state:'complete',completion:'prompt-observed',exitCode:null,
                    streams:{serial:expected},readableOutput:expected};
            });
        assert.equal(primary.length,2);
        const catalog=await page.evaluate(()=>window.memoryProduct.catalog());
        const result=await exerciseProductResults(page,{
            transport:'serial',
            catalog:catalog.map((row)=>primary.find((item)=>item.id===row.id)??row) as ResultsCapture[],
            selection:[primary[0]],
            search:{query:tail,expectedIds:primary.map((row)=>row.id)},
            evidenceDirectory:path.join(root,'results'),maxDownloadBytes:4*1024**2,
            requireCrossPage:false,clear:'none',reopen:'none',
            nativeDownload:host.reportDownload,nativeCancelRecovery:host.cancelHeldReport,
        });
        assert.deepEqual(result.exports[0].captureIds,[primary[0].id]);
    } finally {
        if(host) await host.close();
        await fs.rm(root, {recursive:true,force:true});
    }
    console.log('cancel-trial: native held-read cancellation and same-capture retry passed');
}
void trial().catch((error:unknown)=>{ console.error(error); process.exitCode=1; });
