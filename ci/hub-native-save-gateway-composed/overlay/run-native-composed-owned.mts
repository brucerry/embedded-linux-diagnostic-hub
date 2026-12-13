import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createNativeAggregateDriver} from './memory-product-aggregate-native';
import {ordinaryTimingPlan} from './ordinary-workload-timing.mjs';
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
const timer=setTimeout(()=>controller.abort(Error('Composed quota budget exhausted')),310000);
let driver:Awaited<ReturnType<typeof createNativeAggregateDriver>>|undefined;
const errors:unknown[]=[];
const receipts:unknown[]=[];
const cancelReceipts:unknown[]=[];
const phaseReceipts:{ordinal:number;qualification:boolean}[]=[];
let passed=false;
try {
    driver=await createNativeAggregateDriver({
        lane:'desktop', profile:path.join(root,'profile'), gcMode:'normal', ordinarySizing:true, nativeQuotaEvidenceCycle:true, ownedRecoveryPilot:true, phaseTiming:true,
        signal:controller.signal, workDeadlineMs:Number(process.hrtime.bigint()/1000000n)+300000,
        async emit(name, value){
            if(name==='aggregate-native-read-quota-cycle-evidence-only')receipts.push(value);
            if(name==='aggregate-native-cancel-cycle-evidence-only')cancelReceipts.push(value);
            if(name==='aggregate-native-phase-timing')phaseReceipts.push(value as {ordinal:number;qualification:boolean});
        },
    });
    const active=driver;
    const read=async (ordinal:number)=>{
        const rows=await active.sampleProcesses({quiescent:true,forceGc:false});
        return {ordinal,ms:performance.now(),rows};
    };
    const observations=[await read(0)];
    const captureIds=new Set<string>();
    const elapsed=[];
    const plan=ordinaryTimingPlan.slice(0,2);
    for(const input of plan){
        const {ordinal}=input;
        const started=performance.now();
        const result=await active.cycle(input);
        const workDone=performance.now();
        assert.ok(result.coverage.includes('export-json'));
        assert.ok(result.coverage.includes('clear-reopen'));
        assert.ok(result.coverage.includes('reload'));
        const owners=await active.snapshotOwners('composed-quota-after-'+ordinal);
        for(const k of ['writer','reader','pin','export','cleanup'])assert.equal(owners[k],0,k);
        for(const count of Object.values(owners))assert.equal(count,0);
        const afterOwners=performance.now();
        const sample=await read(ordinal+1);
        observations.push(sample);
        assert.ok(started<workDone&&workDone<=afterOwners&&afterOwners<=sample.ms);
        elapsed.push({ordinal,catalogMode:input.catalogMode,payloadBytes:input.payloadBytes,
            workMs:Math.round(workDone-started),cycleThroughSampleMs:Math.round(sample.ms-started)});
        assert.equal(phaseReceipts.length,ordinal+1);
        assert.equal(phaseReceipts[ordinal].ordinal,ordinal);
        assert.equal(phaseReceipts[ordinal].qualification,false);
        console.log('::notice title=Native full cycle phase timing::'+JSON.stringify(phaseReceipts[ordinal]));
        assert.equal(receipts.length,ordinal+1);
        const receipt=receipts[ordinal] as {ordinal:number;captureId:string;failureJoined:boolean;exactCapture:boolean;retryBytes:number;qualification:boolean};
        assert.equal(receipt.ordinal,ordinal);
        assert.equal(cancelReceipts.length,ordinal+1);
        const c=cancelReceipts[ordinal] as {ordinal:number;captureId:string;cancelJoined:boolean;exactCapture:boolean;elapsedMs:number;qualification:boolean};
        assert.equal(c.ordinal,ordinal);
        assert.equal(c.captureId,receipt.captureId);
        assert.equal(c.cancelJoined&&c.exactCapture,true);
        assert.ok(Number.isSafeInteger(c.elapsedMs)&&c.elapsedMs>0);
        assert.equal(c.qualification,false);
        console.log('::notice title=Native paired recovery timing::'+JSON.stringify({ordinal,cancelAndRetryMs:c.elapsedMs,qualification:false}));
        assert.match(receipt.captureId,/^[0-9a-f-]{36}$/);
        assert.ok(!captureIds.has(receipt.captureId));
        captureIds.add(receipt.captureId);
        assert.equal(receipt.failureJoined,true);
        assert.equal(receipt.exactCapture,true);
        assert.ok(Number.isSafeInteger(receipt.retryBytes)&&receipt.retryBytes>64&&receipt.retryBytes<65536);
        assert.equal(receipt.qualification,false);
    }
    const observation=validateDiagnosticSnapshots(observations,'paired');
    assert.equal(observation.releaseAccepted,false);
    console.log('::notice title=Aggregate workload cycle timings::'+JSON.stringify({elapsed,qualification:false}));
    passed=true;
}catch (error){errors.push(error);}
finally{
    if(driver){
        try{await driver.teardown();}catch(error){errors.push(error);}
        try{await driver.assertDescendantsExited();}catch(error){errors.push(error);}
    }
    clearTimeout(timer);
}
if(errors.length)throw new AggregateError(errors,'Composed native quota diagnostic did not complete.');
assert.equal(passed,true);
console.log('::notice title=Composed Linux Cancel and quota recovery::Two 33 MiB workload cycles in one profile: held-read Cancel and quota failure independently joined without output, same capture retried exactly, required process samples and zero owners after each reload, clean exit. Not soak qualification.');
