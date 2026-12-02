import assert from 'node:assert/strict';
import test from 'node:test';
import {readbackFixture} from './fixtures/archive-readback-memory.ts';
import {selectHostedWebResourceInput} from '../scripts/lib/hosted-web-resource-selection.mjs';

async function fixture() {
    const f = await readbackFixture('web');
    const c = f.selection.context;
    return {
        environment: {
            RUNNER_ENVIRONMENT:'github-hosted', GITHUB_REPOSITORY:'brucerry/embedded-linux-diagnostic-hub',
            GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/review/v060-web-hosted-producer',
            GITHUB_RUN_ATTEMPT:c.runAttempt,GITHUB_RUN_ID:c.runId,HUB_CHECK_RUN_ID:'100000012345',
            GITHUB_WORKFLOW_SHA:c.sourceCommit,GITHUB_SHA:c.sourceCommit,GITHUB_JOB:c.jobKey,
        },
        checkout:{commit:c.sourceCommit,tree:c.sourceTree,version:c.version},
        raw:{
            archiveBytes:Buffer.from(f.files.get(f.record.archive.name)),
            checksumBytes:Buffer.from(f.files.get(f.record.checksum.name)),
            buildRecordBytes:Buffer.from(f.files.get('web-build.json')),
        },
        archivePin:{...f.record.archive},
    };
}
test('only independently pinned same-job bytes yield an unqualified input preflight',async()=>{
    const f=await fixture();
    const {record}=selectHostedWebResourceInput(f);
    assert.equal(record.observer.jobId,f.environment.HUB_CHECK_RUN_ID);
    assert.deepEqual(record.archive,f.archivePin);
    assert.equal(record.browserExecutableAdmitted,false);
    assert.equal(record.resourceMeasured,false);
    assert.equal(record.releaseAcceptance,false);
});
test('foreign job, run/attempt, workflow SHA, source tree, or archive refused',async()=>{
    for(const [field,value] of [['GITHUB_JOB','different'],['GITHUB_RUN_ID','999'],['HUB_CHECK_RUN_ID','0'],
        ['GITHUB_RUN_ATTEMPT','2'],['GITHUB_WORKFLOW_SHA','a'.repeat(40)],['GITHUB_EVENT_NAME','pull_request']]){
        const f=await fixture();f.environment[field]=value;
        assert.throws(()=>selectHostedWebResourceInput(f),undefined,field);
    }
    const f=await fixture();f.checkout.tree='9'.repeat(40);
    assert.throws(()=>selectHostedWebResourceInput(f));
    const old=await fixture();old.archivePin.sha256='9'.repeat(64);
    assert.throws(()=>selectHostedWebResourceInput(old));
    const bad=await fixture();bad.raw.checksumBytes[0]^=1;
    assert.throws(()=>selectHostedWebResourceInput(bad));
});
