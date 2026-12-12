import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createNativeAggregateDriver} from './memory-product-aggregate-native';
import {ordinaryTimingPlan,summarizeTiming} from './ordinary-workload-timing.mjs';
import {validateDiagnosticSnapshots} from './paired-workload-observations.mjs';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.platform,'linux');
assert.ok(process.getuid()>0);
assert.equal(process.argv.length,3);
const root=process.argv[2];
assert.ok(path.isAbsolute(root)&&path.normalize(root)===root);
assert.match(path.basename(root),/^\.a\.[A-Za-z0-9]{8}$/);
assert.equal(await fs.realpath(root),root);
const st=await fs.lstat(root);
assert.ok(st.isDirectory()&&st.uid===process.getuid()&&(st.mode&0o777)===0o700);
assert.deepEqual(await fs.readdir(path.join(root,'native-downloads')),[]);
const controller=new AbortController();
const timer=setTimeout(()=>controller.abort(Error('Ordinary timing budget exhausted')),310000);
let driver:Awaited<ReturnType<typeof createNativeAggregateDriver>>|undefined;
const errors:unknown[]=[];
let receipt:ReturnType<typeof summarizeTiming>|undefined;
try {
    driver=await createNativeAggregateDriver({
        lane:'desktop', profile:path.join(root,'profile'), gcMode:'normal', ordinarySizing:true,
        signal:controller.signal, workDeadlineMs:Number(process.hrtime.bigint()/1000000n)+300000,
        async emit(){},
    });
    const active=driver;
    const read=async (ordinal:number)=>{
        const rows=await active.sampleProcesses({quiescent:true,forceGc:false});
        return {ordinal,ms:performance.now(),rows};
    };
    const observations=[await read(0)];
    const times=[];
    for(const input of ordinaryTimingPlan) {
        const startMs=performance.now();
        const result=await active.cycle(input);
        const workDoneMs=performance.now();
        assert.ok(result.coverage.length>0);
        const owners=await active.snapshotOwners('ordinary-after-'+input.ordinal);
        for(const k of ['writer','reader','pin','export','cleanup'])
            assert.equal(owners[k],0,'Unexpected carryover: '+k);
        for(const count of Object.values(owners))assert.equal(count,0);
        const ownersVerifiedMs=performance.now();
        const sampled=await read(input.ordinal+1);
        observations.push(sampled);
        times.push({...input,startMs,workDoneMs,ownersVerifiedMs,sampleDoneMs:sampled.ms,
            ownerZeroVerified:true,requiredRssObserved:true});
    }
    const sampleReceipt=validateDiagnosticSnapshots(observations,'ordinary');
    assert.equal(sampleReceipt.snapshots.length,7);
    assert.equal(sampleReceipt.releaseAccepted,false);
    receipt=summarizeTiming(times);
}catch (error){errors.push(error);}
finally{
    if(driver){
        try{await driver.teardown();}catch(error){errors.push(error);}
        try{await driver.assertDescendantsExited();}catch(error){errors.push(error);}
    }
    clearTimeout(timer);
}
if(errors.length)throw new AggregateError(errors,'Ordinary timing diagnostic did not complete');
assert.equal(receipt?.qualification,false);
const {count,medianMs,maxMs,elapsedMs}=receipt!;
console.log(`::notice title=Native test-build timing::Cycles ${count}; median ${Math.round(medianMs)} ms; max ${Math.round(maxMs)} ms; elapsed ${Math.round(elapsedMs)} ms; qualification false.`);
