import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import {createProductNative} from './memory-product-native-host';
import {exerciseProductSerial} from './memory-product-ui';
import {resultsView,resetFilters} from './memory-product-results-ui';
import {runNativeAggregateSaveCycle} from './aggregate-save-cycle.mjs';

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
const host=await createProductNative({
    profile:path.join(ownedRoot,'profile'),gcMode:'normal',coldStart:true,saveFaultMode:'owned-cycles',
    workDeadlineMs:Number(process.hrtime.bigint()/1000000n)+180000,
    async emit() {},
});
const errors:unknown[]=[];
try{
    await host.page.evaluate(()=>window.memoryProduct.mount());
    const first=await exerciseProductSerial(host.page,{ordinal:86701,payloadBytes:262144,viewer:false,nativeDownload:host.download});
    const fixtureRows=first.catalog.filter(row=>row.command==='product-qualification-86701'&&row.state==='complete');
    assert.equal(fixtureRows.length,2,'the serial fixture must produce its normal rearm capture');
    const capture=fixtureRows.filter(row=>row.committedBytes===262144+new TextEncoder().encode('\r\nqualification# ').length);
    assert.equal(capture.length,1,'expected one fresh completed selected capture');
    const id=capture[0].id;
    assert.match(id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const view=await resultsView(host.page,'serial'); await resetFilters(view);
    const clear=view.getByRole('button',{name:'Clear selection',exact:true});
    if(await clear.isEnabled())await clear.click();
    await view.getByLabel('Search automation results',{exact:true}).fill('product-qualification-86701');
    await view.locator('.automation-results[aria-busy="false"] tr[data-capture-id="'+id+'"] input[type=checkbox]').check({timeout:3500});
    await view.getByLabel('Export scope',{exact:true}).selectOption('selected');
    await view.getByLabel('Export format',{exact:true}).selectOption('text');
    const pid=host.application.process().pid;
    assert.ok(pid&&pid>1);
    const stat=await fs.readFile('/proc/'+pid+'/stat','utf8'), ticks=stat.slice(stat.lastIndexOf(') ')+2).split(' ')[19];
    const result=await runNativeAggregateSaveCycle({
        host,captureId:id,challenge:token,pid,ticks,faultRoot:path.dirname(marker),
    });
    assert.equal(result.evidence,'native-save-recovery');
    assert.deepEqual(host.errors(),[]);
}catch(e){errors.push(e)}
try{await host.close();await host.assertExited()}catch(e){errors.push(e)}
if(errors.length)throw new AggregateError(errors,'Guarded native diagnostic did not complete');
console.log('Single native memory-host Save diagnostic and shutdown verified; gateway and qualification not run.');
