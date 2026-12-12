import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import {createNativeAggregateDriver} from './memory-product-aggregate-native';
import {pairedSaveRounds} from './combined-gateway-save-rounds';
import {validateDiagnosticSnapshots} from './paired-workload-observations.mjs';

assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.platform,'linux');
assert.ok(process.getuid()>0);
const [root,first,second]=process.argv.slice(2);
assert.equal(process.argv.length,5);
assert.ok(path.isAbsolute(root)&&path.normalize(root)===root);
assert.match(path.basename(root),/^\.a\.[A-Za-z0-9]{8}$/);
assert.equal(await fs.realpath(root),root);
const rootStat=await fs.lstat(root);
assert.ok(rootStat.isDirectory()&&rootStat.uid===process.getuid()&&(rootStat.mode&0o777)===0o700);
const plan=pairedSaveRounds(first,second);
const devices=new Set<number>();
for(const {token} of plan.rounds){
    const full=path.join(root,'native-downloads','save-fault',token,'full');
    const retry=path.join(root,'native-downloads','save-fault',token,'retry');
    assert.equal(await fs.realpath(full),full);
    assert.equal(await fs.realpath(retry),retry);
    const fault=await fs.statfs(full,{bigint:true});
    const ordinary=await fs.statfs(retry,{bigint:true});
    assert.ok(fault.type===0x01021994n&&fault.bavail*fault.bsize<262144n);
    assert.ok(ordinary.bavail*ordinary.bsize>=1048576n);
    const fullStat=await fs.stat(full), retryStat=await fs.stat(retry);
    assert.notEqual(fullStat.dev,retryStat.dev);
    assert.ok(!devices.has(fullStat.dev),'Fault rounds share a device');
    devices.add(fullStat.dev);
}
const controller=new AbortController();
const timer=setTimeout(()=>controller.abort(Error('Paired diagnostic bound exceeded')),380000);
const errors:unknown[]=[];
let driver:Awaited<ReturnType<typeof createNativeAggregateDriver>>|undefined,verifiedCycles=0;
let observationCount=0;
try {
    driver=await createNativeAggregateDriver({
        lane:'desktop',profile:path.join(root,'profile'),gcMode:'normal',
        saveDiagnosticPair:[{token:first,ordinal:1},{token:second,ordinal:2}],
        signal:controller.signal,workDeadlineMs:Number(process.hrtime.bigint()/1000000n)+370000,
        async emit(stage,value){
            if(stage==='aggregate-native-save-diagnostic'){
                const r=value as {ordinal:number;challenge:string;captureId:string;pid:number;evidence:string};
                plan.record(r.ordinal,r);
            }else if(stage==='aggregate-native-cycle'){
                assert.equal((value as {input:{ordinal:number}}).input.ordinal,verifiedCycles+1);
                verifiedCycles++;
            }
        },
    });
    const activeDriver=driver;
    const sample=async (ordinal:number) => {
        const rows=await activeDriver.sampleProcesses({quiescent:true,forceGc:false});
        return {ordinal,ms:performance.now(),rows};
    };
    const observations=[await sample(0)];
    for(const {input} of plan.rounds){
        const result=await driver.cycle(input);
        assert.ok(result.coverage.length>0);
        const owners=await driver.snapshotOwners('paired-after-'+input.ordinal);
        for(const k of ['writer','reader','pin','export','cleanup'])
            assert.equal(owners[k],0,'Unexpected carryover: '+k);
        observations.push(await sample(input.ordinal));
    }
    assert.equal(verifiedCycles,2);
    plan.assertComplete();
    const observationReceipt=validateDiagnosticSnapshots(observations);
    assert.equal(observationReceipt.releaseAccepted,false);
    observationCount=observationReceipt.snapshots.length;
    assert.ok(Object.hasOwn(driver.capabilities.unsupported,'export-failure'));
}catch(error){errors.push(error);}
finally{
    if(driver){
        try{await driver.teardown();}catch(error){errors.push(error);}
        try{await driver.assertDescendantsExited();}catch(error){errors.push(error);}
    }
    clearTimeout(timer);
}
if(errors.length) throw new AggregateError(errors,'Paired Gateway and Save diagnostic did not complete');
if(observationCount!==3)throw Error('Expected three validated memory checkpoints');
console.log('Validated normal-mode RSS availability at three checkpoints in the test-overlay build; no memory threshold or release qualification.');
console.log('Two diagnostic native cycles, distinct fault volumes and results, one PID, zero carryover and clean exit. Not full memory qualification.');
