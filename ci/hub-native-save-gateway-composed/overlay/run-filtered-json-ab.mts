import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {expect} from '@playwright/test';
import {createProductNative} from './memory-product-native-host';
import {resultsView} from './memory-product-results-ui';

assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.HUB_FILTERED_JSON_AB,'1');
assert.equal(process.platform,'linux');
assert.ok(process.getuid()>0);
assert.equal(process.argv.length,4);
const [root,arm]=process.argv.slice(2);
assert.ok(['baseline','one-pass'].includes(arm));
assert.ok(path.isAbsolute(root)&&path.normalize(root)===root);
assert.match(path.basename(root),/^\.filterab\.[A-Za-z0-9]{8}$/);
assert.equal(await fs.realpath(root),root);
for(const part of ['', 'profile']){
    const file=path.join(root,part);
    const st=await fs.lstat(file);
    assert.ok(st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(st.mode&0o777)===0o700);
    assert.equal(await fs.realpath(file),file);
}
const needle='filtered-json-ab-owned-search-tail';
let host:Awaited<ReturnType<typeof createProductNative>>|undefined;
let receipt:Record<string,unknown>|undefined;
const errors:unknown[]=[];
try {
    host=await createProductNative({profile:path.join(root,'profile'),gcMode:'normal',
        frozenDiagnosticRenderer:true,workDeadlineMs:Number(process.hrtime.bigint()/1000000n)+270000,
        async emit(){},
    });
    const view=await resultsView(host.page,'serial');
    const rows=view.locator('.automation-results tr[data-capture-id]');
    await expect(rows).toHaveCount(1);
    const id=await rows.first().getAttribute('data-capture-id');
    assert.match(id??'',/^[a-f0-9-]{36}$/);
    await view.getByLabel('Search automation results',{exact:true}).fill(needle);
    await view.getByLabel('Export scope',{exact:true}).selectOption('filtered');
    await view.getByLabel('Export format',{exact:true}).selectOption('json');
    const button=view.getByRole('button',{name:'Download QA results',exact:true});
    const start=performance.now();
    const data=await host.reportDownload('json',()=>button.click(),true);
    const elapsedMs=Math.round(performance.now()-start);
    assert.ok(data.length>33*1024**2&&data.length<65*1024**2);
    const parsed=JSON.parse(data.toString('utf8'));
    assert.equal(parsed.schemaVersion,3);
    assert.equal(parsed.scope.filter.query,needle);
    assert.equal(parsed.captures.length,1);
    assert.equal(parsed.summary.captures,1);
    assert.equal(parsed.summary.complete,1);
    assert.equal(parsed.summary.verifiedCommittedBytes,33*1024**2+Buffer.byteLength(needle));
    receipt={arm,bytes:data.length,sha:createHash('sha256').update(data).digest('hex'),elapsedMs,
        exceedsPriorObservation:elapsedMs>10000,qualification:false};
} catch(error){errors.push(error);}
finally{
    if(host){
        try{await host.close();}catch(error){errors.push(error);}
        try{await host.assertExited();}catch(error){errors.push(error);}
    }
}
if(errors.length)throw new AggregateError(errors,'Filtered JSON A/B native arm failed.');
assert.ok(receipt);
console.log(JSON.stringify(receipt));
