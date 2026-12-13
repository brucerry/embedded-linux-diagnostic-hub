import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {expect} from '@playwright/test';
import {createProductNative} from './memory-product-native-host';
import {nativeReadQuotaCycle} from './native-read-quota-cycle';
import {inspectProductResultsReport,resultsView} from './memory-product-results-ui';

assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.HUB_TEST_OWNED_EXPORT,'1');
assert.equal(process.platform,'linux');
assert.ok((process.getuid?.()??0)>0);
assert.equal(process.argv.length,3);
const root=process.argv[2];
assert.ok(path.isAbsolute(root)&&path.normalize(root)===root);
assert.match(path.basename(root),/^\.filterab\.[A-Za-z0-9]{8}$/);
for(const part of ['', 'profile','native-downloads']){
    const file=path.join(root,part),st=await fs.lstat(file);
    assert.ok(st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid?.()&&(st.mode&0o777)===0o700);
    assert.equal(await fs.realpath(file),file);
}
let host:Awaited<ReturnType<typeof createProductNative>>|undefined;
const errors:unknown[]=[];
let passed=false;
try{
    host=await createProductNative({profile:path.join(root,'profile'),gcMode:'normal',
        frozenDiagnosticRenderer:true,requireOwnedExportJoin:true,workDeadlineMs:Number(process.hrtime.bigint()/1000000n)+240000,async emit(){}});
    const active=host,view=await resultsView(active.page,'serial');
    const privateOwnedCounts=()=>active.application.evaluate(()=>{
        const native=(globalThis as any).__memoryProductCapture;
        if(!native||!Number.isInteger(native.ownedPending)||!Number.isInteger(native.ownedCancelPending))
            throw Error('Native owned export calls cannot be observed.');
        return [native.ownedPending,native.ownedCancelPending];
    });
    await expect.poll(privateOwnedCounts).toEqual([0,0]);
    const rows=view.locator('.automation-results tr[data-capture-id]');
    await expect(rows).toHaveCount(1);
    const id=await rows.first().getAttribute('data-capture-id');
    assert.match(id??'',/^[a-f0-9-]{36}$/);
    await rows.first().locator('input[type=checkbox]').check();
    await view.getByLabel('Export scope',{exact:true}).selectOption('selected');
    const button=view.getByRole('button',{name:'Download QA results',exact:true});
    for(let repeat=0;repeat<2;repeat++){
        await rows.first().locator('input[type=checkbox]').check();
        await view.getByLabel('Export scope',{exact:true}).selectOption('selected');
        await active.reportRefusal('json',async()=>{
            await active.readFault.arm('hold');
            let released=false;
            try{
                await button.click();
                await expect.poll(async()=>(await active.readFault.status()).entered).toBe(true);
                await expect.poll(privateOwnedCounts).toEqual([1,0]);
                const cancel=view.getByRole('button',{name:'Cancel export',exact:true});
                await expect(cancel).toBeVisible();
                await cancel.click();
                await expect.poll(privateOwnedCounts).toEqual([1,1]);
                await expect(button).toBeDisabled();
                assert.equal((await active.readFault.status()).released,false);
                await active.readFault.release();
                released=true;
                await expect(view.getByText('Export cancelled.',{exact:true})).toBeVisible();
                await expect(button).toBeEnabled();
                await expect(cancel).toHaveCount(0);
                await expect.poll(privateOwnedCounts).toEqual([0,0]);
                const s=await active.readFault.snapshot();
                for(const name of ['export','reader','pin'])assert.equal(s.capture?.owners[name],0);
                await active.consumeFailedDownloads();
            } finally {
                const status=await active.readFault.status();
                if(!released&&status.entered&&!status.released)await active.readFault.release();
                await active.readFault.clear();
            }
        });
        await expect(rows).toHaveCount(1);
        assert.equal(await rows.first().getAttribute('data-capture-id'),id);
        const result=await active.reportDownload('json',async()=>{
            await button.click();
            // Legacy reportDownload observes only host.exports. For the new route wait for
            // the actual renderer commit reply and its owned counters before it checks disk.
            await expect(view.getByText('Export saved.',{exact:true})).toBeVisible();
            await expect.poll(privateOwnedCounts).toEqual([0,0]);
        });
        const marker=Buffer.from('filtered-json-ab-owned-search-tail');
        const bytes=262144+marker.length;
        const sha256=createHash('sha256').update(Buffer.alloc(262144,120)).update(marker).digest('hex');
        const capture={
            id:id!,sequence:1,transport:'serial' as const,command:'fixture command',name:'Synthetic export capture',
            state:'complete' as const,committedBytes:bytes,streams:{serial:{bytes,sha256}},
        };
        const verified=inspectProductResultsReport('json',result,[capture]);
        assert.equal(verified.identityAttested,true);
        assert.deepEqual(verified.captureIds,[id]);
        await expect.poll(privateOwnedCounts).toEqual([0,0]);
        const read=await nativeReadQuotaCycle(active,capture);
        assert.equal(read.failureJoined,true);
        assert.equal(read.exactCapture,true);
        await expect.poll(privateOwnedCounts).toEqual([0,0]);
        const closed=await active.readFault.snapshot();
        for(const name of ['export','reader','pin'])assert.equal(closed.capture?.owners[name],0);
        assert.deepEqual(active.errors(),[]);
    }
    assert.deepEqual(active.errors(),[]);
    passed=true;
} catch(error){errors.push(error);}
finally{
    if(host){
        try{await host.close();}catch(error){errors.push(error);}
        try{await host.assertExited();}catch(error){errors.push(error);}
    }
}
if(errors.length)throw new AggregateError(errors,'Native sequential recovery test-build prototype did not complete.');
assert.equal(passed,true);
console.log('::notice title=Native user Cancel prototype::Two rounds of visible held-read Cancel and timestamp-independent scoped read-quota refusal joined with no output; exact retries and clean exit. Prototype source overlay, not release package or soak qualification.');
