import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {bindReviewRecord} from './bind-review-record.mjs';

const [root,mode,...browsers]=process.argv.slice(2);
assert.ok(mode==='before'||mode==='after');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.GITHUB_JOB,'mac-observer');
const keys=['run','attempt','sourceCommit','archiveSHA256','checksumSHA256','inventorySHA256','recordSHA256'];
const tuple=process.env.SELECTED_LINUX.split(':');
assert.equal(tuple.length,keys.length);
const expected={run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,
    sourceCommit:process.env.GITHUB_SHA,toolingCommit:process.env.GITHUB_SHA};
const producer={...Object.fromEntries(keys.map((k,i)=>[k,tuple[i]])),toolingCommit:expected.toolingCommit};
const hash=b=>createHash('sha256').update(b).digest('hex');
const read=name=>readFileSync(path.join(root,name));
const b=read('selected.json'), r=JSON.parse(b);
assert.equal(r.sourceCommit,expected.sourceCommit);
assert.equal(r.releaseAcceptance,false);
const local={...expected,archiveSHA256:hash(read('candidate/release/Diagnostic-Hub-Web-0.6.0.zip')),
    checksumSHA256:hash(read('web.zip.sha256')),inventorySHA256:hash(read('inventory.json')),
    custodyRecordSHA256:hash(b)};
for(const k of ['archiveSHA256','checksumSHA256','inventorySHA256'])assert.equal(local[k],r[k]);
const binding=bindReviewRecord(producer,local,expected);
const bindingFile=path.join(root,'producer-digest-binding.json');
if(mode==='before'){
    assert.equal(browsers.length,0);
    writeFileSync(bindingFile,JSON.stringify(binding)+'\n',{flag:'wx',mode:0o400});
}else{
    assert.deepEqual(binding,JSON.parse(readFileSync(bindingFile)));
    assert.equal(browsers.length,2);
    for(const file of browsers){
        const v=JSON.parse(readFileSync(file));
        assert.deepEqual([v.page_ready,v.reload,v.normal_exit,v.archive_unchanged],[true,true,true,true]);
        assert.equal(v.archiveSHA256,binding.archiveSHA256);
        assert.equal(v.recordSHA256,binding.localCustodyRecordSHA256);
    }
}
