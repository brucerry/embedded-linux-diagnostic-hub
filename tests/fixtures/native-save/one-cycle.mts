import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createQualificationDriver } from '../memory-product-aggregate';
assert.equal(process.env.HUB_DIAGNOSTIC_NATIVE_SAVE_PROBE, '1');
const evidence=process.argv[2];
assert.ok(evidence && path.isAbsolute(evidence));
const home=await fs.mkdtemp(path.join(evidence,'one-cycle-'));
let receipts=0, failures=0;
const signal=AbortSignal.timeout(180000);
const driver=await createQualificationDriver({
    lane:'desktop', gcMode:'normal', viewer:false, profile:path.join(home,'profile'), signal,
    async emit(stage,data){
        if(stage==='native-save-diagnostic'){
            const r=data as {exportOwners:number; retryBytes:number; retrySHA256:string; memoryQualified:boolean};
            assert.equal(r.exportOwners,0);
            assert.equal(r.memoryQualified,false);
            assert.ok(r.retryBytes>0 && /^[a-f0-9]{64}$/.test(r.retrySHA256));
            receipts++;
            console.log('Native Save diagnostic passed; not full soak or packaged qualification.');
        }
        if(stage.endsWith('-failed'))failures++;
    }
});
try{
    await driver.cycle({phase:'warmup',ordinal:2,payloadBytes:65536,catalogMode:'constant'});
    assert.equal(receipts,1);
    assert.equal(failures,0);
}finally{
    await driver.teardown();
    await driver.assertDescendantsExited();
}
