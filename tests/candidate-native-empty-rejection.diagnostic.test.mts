import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { NativeCaptureHost } from '../electron/capture-host';
import { NativeCaptureStore, isCaptureExportCleanupFailure } from '../electron/capture-store';
import { createNativeExportIngress } from '../electron/native-export-ingress';
import { CaptureWriter } from '../shared/capture-writer';
import { observeCandidateNativeCapture as observe } from './fixtures/memory-product-candidate-capture';
test('exact native ingress rejects a no-match report before publication and joins owners',async()=>{
    // macOS may expose its temporary directory through /var or /tmp aliases.
    const parent=await fs.realpath(os.tmpdir());
    const dir=await fs.mkdtemp(path.join(parent,'hub-native-empty-'));
    assert.equal(await fs.realpath(dir),dir);
    const file=path.join(dir,'refused.json');
    let calls=0;
    const host=await NativeCaptureHost.open(dir,{profileOwned:true},async format=>{
        assert.equal(format,'json');calls++;return file;
    });
    const store=(host as unknown as {store:NativeCaptureStore}).store;
    const ingress=createNativeExportIngress({open:async()=>host,admissible:()=>true,unresolved:isCaptureExportCleanupFailure});
    try {
        const stamp='2026-12-22T00:00:00.000Z';
        const writer=await CaptureWriter.begin(store,{transport:'serial',receiveTimeSource:'local-client',
            runId:'fixture',stepId:'one',name:'Ownership',command:'fixture',startedAt:stamp});
        await writer.append(Buffer.from('actual native report bytes'),stamp,'serial');
        await writer.finish('prompt-observed');
        const before=(await fs.readdir(dir)).sort();
        const owner={};
        await assert.rejects(ingress.dispatch(owner,{op:'start',id:1,format:'json',
            scope:{filter:{transport:'serial',query:'__no_results_proven_unique'}}}),
            error=>error instanceof Error&&error.message==='No stored captures match this export.'
            && !isCaptureExportCleanupFailure(error));
        assert.equal(calls,1);
        await assert.rejects(fs.lstat(file),{code:'ENOENT'});
        assert.deepEqual((await fs.readdir(dir)).sort(),before);
        const joined=observe(host,ingress);
        assert.ok(joined&&joined.services.storeOpen&&Object.values(joined.owners).every(n=>n===0));
        await host.shutdown();
        const retired=observe(host,ingress);
        assert.ok(retired&&Object.values(retired.owners).every(n=>n===0)&&Object.values(retired.services).every(n=>n===false));
    }finally{await host.shutdown();await fs.rm(dir,{recursive:true});}
});
