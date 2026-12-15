import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import { instrumentProductSource } from './memory-product-instrument';
import { trackProductPageRun, readProductPageCustody } from './memory-product-page-refs';
import { ActivityReleaseQueue } from '../../src/features/automation/activity-release';

test('the exact Automation Start probe includes acquisition, retirement and final continuation', () => {
    const file='src/features/automation/AutomationPage.tsx';
    const source=readFileSync(new URL('../../'+file,import.meta.url),'utf8');
    const probe=instrumentProductSource(source,'/'+file,'release-1eacd58')!;
    const start=probe.code.indexOf('const start = __trackProductPageRun(');
    const finish=probe.code.indexOf('const edit =',start);
    const body=probe.code.slice(start,finish);
    assert(start>0 && finish>start);
    assert.match(body,/lease = await desktop\?\.acquireAutomationActivity/);
    assert.match(body,/cleanupActivityRetirement.current = retire/);
    assert.match(body,/else await retire\(\)\.catch/);
    assert.doesNotThrow(()=>transformSync(probe.code,{loader:'tsx'}));
    assert.throws(()=>instrumentProductSource(source+'\n','/'+file,'release-1eacd58'),/preimage/);
    assert.throws(()=>instrumentProductSource(source,'/'+file,'current-e9bb9bc'),/preimage/);
});

test('the wrapped start remains owned while the real activity queue awaits release', async () => {
    let allow!: () => void;
    const held=new Promise<void>(resolve=>{allow=resolve;});
    const queue=new ActivityReleaseQueue(()=>{});
    let resumed=0;
    const start=trackProductPageRun(async()=>{
        await queue.create(()=>held,[()=>{resumed++;}])();
    });
    const active=start();
    assert.equal(readProductPageCustody().pendingRuns,1);
    assert.equal(resumed,0);
    allow();
    await active;
    assert.equal(readProductPageCustody().pendingRuns,0);
    assert.equal(resumed,1);
});
