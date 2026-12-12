import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import {createNativeAggregateDriver} from './memory-product-aggregate-native';
import {combinedSaveInput} from './combined-gateway-save-input';

assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.platform,'linux');
assert.ok(process.getuid()>0);
const [ownedRoot,token] = process.argv.slice(2);
assert.ok(path.isAbsolute(ownedRoot)&&path.normalize(ownedRoot)===ownedRoot);
assert.match(path.basename(ownedRoot),/^\.a\.[A-Za-z0-9]{8}$/);
assert.equal(await fs.realpath(ownedRoot),ownedRoot);
const rootStat=await fs.lstat(ownedRoot);
assert.ok(rootStat.isDirectory()&&rootStat.uid===process.getuid()&&(rootStat.mode&0o777)===0o700);
assert.match(token,/^[a-f0-9]{32}$/);
const marker=path.join(ownedRoot,'native-downloads','save-fault',token,'full');
assert.equal(await fs.realpath(marker),marker);
const capacity=await fs.statfs(marker,{bigint:true});
assert.ok(capacity.type===0x01021994n&&capacity.bavail*capacity.bsize<262144n);
const cycleInput = combinedSaveInput(1);
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(Error('Combined diagnostic deadline exceeded')), 210000);
const witnesses = new Set<string>();
const errors: unknown[] = [];
let driver: Awaited<ReturnType<typeof createNativeAggregateDriver>> | undefined;
try {
    driver = await createNativeAggregateDriver({
        lane:'desktop', profile:path.join(ownedRoot,'profile'), gcMode:'normal',
        saveDiagnostic:{token,ordinal:cycleInput.ordinal}, signal:controller.signal,
        workDeadlineMs:Number(process.hrtime.bigint()/1000000n)+200000,
        async emit(stage,evidence) {
            if (stage === 'aggregate-native-save-diagnostic') {
                assert.equal((evidence as {evidence?: string})?.evidence,'native-save-recovery');
                assert.ok(!witnesses.has(stage), 'Duplicate Save receipt');
                witnesses.add(stage);
            } else if (stage === 'aggregate-native-input-identity' || stage === 'aggregate-native-cycle')
                witnesses.add(stage);
        },
    });
    const result = await driver.cycle(cycleInput);
    assert.ok(result.coverage.length>0);
    for (const stage of ['aggregate-native-input-identity','aggregate-native-save-diagnostic','aggregate-native-cycle'])
        assert.ok(witnesses.has(stage), 'Missing exact stage: '+stage);
    const owners = await driver.snapshotOwners('diagnostic-after-cycle');
    assert.ok(Object.keys(owners).length>0);
    assert.ok(Object.hasOwn(driver.capabilities.unsupported,'export-failure'));
} catch (error) {
    errors.push(error);
} finally {
    if (driver) {
        try {await driver.teardown();} catch (error) {errors.push(error);}
        try {await driver.assertDescendantsExited();} catch (error) {errors.push(error);}
    }
    clearTimeout(timer);
}
if (errors.length) throw new AggregateError(errors,'Combined Gateway and Save diagnostic did not complete');
console.log('Combined Gateway and native Save diagnostic passed one warmup cycle and clean exit; no memory qualification.');
