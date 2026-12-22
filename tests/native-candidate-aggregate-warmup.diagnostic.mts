import {createSelectedReadFailureDriver} from './fixtures/native-selected-read-failure-driver';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { scheduledCatalog } from './fixtures/memory-product-aggregate-contract';
import { createNativeAggregateDriver } from './fixtures/memory-product-aggregate-native';

assert.equal(process.platform, 'darwin');
assert.equal(process.arch, 'arm64');
assert.equal(process.env.HUB_PRIVATE_CANDIDATE_NATIVE_RUN, '1');
const runner=await fs.realpath(process.env.RUNNER_TEMP??'');
const root=await fs.realpath(process.env.HUB_PRIVATE_CANDIDATE_WARMUP??'');
assert.equal(path.dirname(root),runner);
assert.match(path.basename(root),/^\.hub-candidate-warmup-[a-zA-Z0-9]+$/);
const marks=new Set<string>();
const workload={ordinal:8,payloadBytes:65536,catalogMode:'constant' as const};
assert.equal(scheduledCatalog(workload.ordinal,workload.catalogMode),1);
const driver=await createNativeAggregateDriver({
    lane:'desktop',sourceProfile:'candidate-native-35ef37b9',
    gcMode:'normal',profile:path.join(root,'profile'),viewer:true,
    workDeadlineMs:Number(process.hrtime.bigint()/1000000n)+600000,
    observeNativeExportWarmup:async({page,view,application,selectedCaptureIds,savedReport})=>{
        await application.evaluate((_e,witness)=>(globalThis as any).__hubPrivateSelectedWarmup.bindPositive(witness.file,witness.sha256),
            {file:savedReport.file,sha256:savedReport.sha256});
        assert.ok(selectedCaptureIds.length===1||selectedCaptureIds.length===2);
        const surface={page,view,application,selectedCaptureIds};
        for(const mode of ['cancelled','read-failure'] as const) {
            const verdict=await createSelectedReadFailureDriver(mode)(surface);
            assert.equal(verdict.selectedCount,selectedCaptureIds.length);
            assert.equal(verdict.qualified,false);
        }
        return application.evaluate(()=>(globalThis as any).__hubPrivateSelectedWarmup.completedPair());
    },
    emit:async(stage,data)=>{marks.add(stage);console.log('Candidate aggregate stage: '+stage);
        if(stage==='aggregate-native-diagnostic-profile-census')console.log(JSON.stringify(data));},
});
let failure:unknown;
try {
    // Explicitly not a measured trial: existing mandatory native gaps remain open.
    for (const mandatory of ['sqlite-catalog-retirement-rebuild','export-cancel','export-failure'])
        assert.ok(Object.hasOwn(driver.capabilities.unsupported,mandatory));
    await assert.rejects(driver.cycle({phase:'measured',...workload}), /measured cycles/);
    const cycle=await driver.cycle({phase:'warmup',...workload});
    for (const required of ['run-success','same-generation-rearm','export-json','export-csv','export-markdown','export-text','stdout-stderr','manual-pty-separate','transport-switch','reload','clear-reopen','search-page-offscreen-selection'])
        assert.ok(cycle.coverage.includes(required), 'Missing actual warmup path: '+required);
    assert.ok(cycle.capturedBytes>0&&cycle.exportedBytes>0);
    for(const required of ['viewer-svg','viewer-png','viewer-pdf','viewer-pointer-keyboard',
        'viewer-reduced-motion','viewer-unmount','viewer-open-close-live','viewer-export-cancel-failure'])
        assert.ok(cycle.coverage.includes(required),'Missing actual native viewer path: '+required);
    const snapshot=await driver.snapshotOwners('after-warmup');
    assert.ok(Object.keys(snapshot).length>0);
    assert.ok(Object.values(snapshot).every(v=>v===0), 'Owner remains after warmup');
    const second=await driver.cycle({phase:'warmup',ordinal:9,payloadBytes:33*1024**2,catalogMode:'growing'});
    assert.ok(second.capturedBytes>=33*1024**2&&second.exportedBytes>=33*1024**2);
    assert.ok(Object.values(await driver.snapshotOwners('after-repeated-warmup')).every(v=>v===0));
    assert.deepEqual(await fs.readdir(path.join(root,'native-downloads')),[]);
    assert.ok(marks.has('aggregate-native-cohort-retired'));
    assert.ok(marks.has('aggregate-native-input-identity')&&marks.has('actual-native-empty-export-refusal')&&marks.has('aggregate-native-cycle')&&marks.has('aggregate-native-export-warmup-diagnostic')&&marks.has('aggregate-native-sqlite-retirement-diagnostic'));
} catch(error){failure=error;}
try{await driver.teardown();await driver.assertDescendantsExited();}
catch(error){if(failure)throw new AggregateError([failure,error],'Candidate aggregate and teardown failed.');throw error;}
if(failure)throw failure;
console.log('HUB_CANDIDATE_COMBINED_WARMUP_DIAGNOSTIC_PASSED');
