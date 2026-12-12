import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createNativeAggregateDriver} from './memory-product-aggregate-native';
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
let passed=false;
try {
    driver=await createNativeAggregateDriver({
        lane:'desktop', profile:path.join(root,'profile'), gcMode:'normal', ordinarySizing:true, nativeQuotaEvidenceCycle:true,
        signal:controller.signal, workDeadlineMs:Number(process.hrtime.bigint()/1000000n)+300000,
        async emit(name, value){
            if(name==='aggregate-native-read-quota-cycle-evidence-only')receipts.push(value);
        },
    });
    const active=driver;
    const read=async (ordinal:number)=>{
        const rows=await active.sampleProcesses({quiescent:true,forceGc:false});
        return {ordinal,ms:performance.now(),rows};
    };
    const before=await read(0);
    const result=await active.cycle({phase:'measured',ordinal:0,catalogMode:'constant',payloadBytes:262144});
    assert.ok(result.coverage.includes('export-json'));
    const owners=await active.snapshotOwners('composed-quota-after');
    for(const k of ['writer','reader','pin','export','cleanup'])assert.equal(owners[k],0,k);
    for(const count of Object.values(owners))assert.equal(count,0);
    const observation=validateDiagnosticSnapshots([before,await read(1)],'composed-quota');
    assert.equal(observation.releaseAccepted,false);
    assert.equal(receipts.length,1);
    const receipt=receipts[0] as {failureJoined:boolean;exactCapture:boolean;retryBytes:number;qualification:boolean};
    assert.equal(receipt.failureJoined,true);
    assert.equal(receipt.exactCapture,true);
    assert.ok(Number.isSafeInteger(receipt.retryBytes)&&receipt.retryBytes>64&&receipt.retryBytes<65536);
    assert.equal(receipt.qualification,false);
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
console.log('::notice title=Composed Linux quota recovery::One 256 KiB workload cycle: native read fault joined without output, exact in-cycle capture saved on retry, required process samples and zero owners verified, clean exit. Not soak qualification.');
