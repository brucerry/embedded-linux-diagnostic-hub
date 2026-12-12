import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {expect} from '@playwright/test';
import {createProductNative} from './memory-product-native-host';
import {exerciseProductResultsReadFault, inspectProductResultsReport, resultsView} from './memory-product-results-ui';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.platform,'linux');
assert.ok(process.getuid()>0);
assert.equal(process.argv.length,3);
const root=process.argv[2];
assert.ok(path.isAbsolute(root)&&path.normalize(root)===root);
assert.match(path.basename(root),/^\.filterab\.[A-Za-z0-9]{8}$/);
for(const part of ['', 'profile','native-downloads']){
    const file=path.join(root,part);
    const st=await fs.lstat(file);
    assert.ok(st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(st.mode&0o777)===0o700);
    assert.equal(await fs.realpath(file),file);
}
let host:Awaited<ReturnType<typeof createProductNative>>|undefined;
const errors:unknown[]=[];
let passed=false;
try{
    host=await createProductNative({profile:path.join(root,'profile'),gcMode:'normal',
        frozenDiagnosticRenderer:true,workDeadlineMs:Number(process.hrtime.bigint()/1000000n)+240000,
        async emit(){}});
    const active=host;
    const view=await resultsView(active.page,'serial');
    const rows=view.locator('.automation-results tr[data-capture-id]');
    await expect(rows).toHaveCount(1);
    const id=await rows.first().getAttribute('data-capture-id');
    assert.match(id??'',/^[a-f0-9-]{36}$/);
    await rows.first().locator('input[type=checkbox]').check();
    await view.getByLabel('Export scope',{exact:true}).selectOption('selected');
    await active.reportRefusal('json',async()=>{
        const result=await exerciseProductResultsReadFault(active.page,view,active.readFault,'quota');
        assert.equal(result.actualStatus.entered,true);
        assert.equal(result.actualStatus.action,'quota');
        await active.consumeFailedDownloads();
        const s=await active.readFault.snapshot();
        for(const key of ['export','reader','pin'])assert.equal(s.capture?.owners[key],0);
    });
    await expect(rows).toHaveCount(1);
    assert.equal(await rows.first().getAttribute('data-capture-id'),id);
    const result=await active.reportDownload('json',()=>view.getByRole('button',{name:'Download QA results',exact:true}).click());
    const value=JSON.parse(result.toString('utf8'));
    assert.equal(value.summary.captures,1);
    assert.equal(value.summary.complete,1);
    assert.deepEqual(value.scope.ids,[id]);
    assert.equal(value.summary.verifiedCommittedBytes,262144+Buffer.byteLength('filtered-json-ab-owned-search-tail'));
    assert.ok(result.length>262144&&result.length<1048576);
    const tail=Buffer.from('filtered-json-ab-owned-search-tail');
    const wantedBytes=262144+tail.length;
    const sha256=createHash('sha256').update(Buffer.alloc(262144,120)).update(tail).digest('hex');
    const verified=inspectProductResultsReport('json',result,[{
        id:id!,sequence:1,transport:'serial',command:'fixture command',name:'Synthetic export capture',
        state:'complete',committedBytes:wantedBytes,streams:{serial:{bytes:wantedBytes,sha256}},
    }]);
    assert.equal(verified.identityAttested,true);
    passed=true;
} catch(error){errors.push(error);}
finally{
    if(host){
        try{await host.close();}catch(error){errors.push(error);}
        try{await host.assertExited();}catch(error){errors.push(error);}
    }
}
if(errors.length)throw new AggregateError(errors,'Native selected JSON quota control failed.');
assert.equal(passed,true);
console.log('::notice title=Native selected JSON quota control::Failure joined, no output, original capture retained, retry saved, clean exit; not soak qualification.');
