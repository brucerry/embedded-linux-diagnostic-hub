'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');

function projectPath(target,ownedRoot) {
    const p=target.endsWith(' (deleted)') ? target.slice(0,-10) : target;
    if (!p.startsWith(ownedRoot+'/')) return null;
    const rel=p.slice(ownedRoot.length+1);
    if (rel.startsWith('profile/captures-v1/') && rel.endsWith('/raw.jsonl')) return 'captureJournal';
    if (!rel.includes('/') && rel.startsWith('.diagnostic-hub-export-')) return 'exportTemporary';
    if (/^capture-[1-9][0-9]*\.(?:json|csv|md)$/.test(rel)) return 'exportOutput';
    return null;
}
function readCounts(pid,ownedRoot,io=fs) {
    assert.ok(Number.isSafeInteger(pid)&&pid>1);
    const root='/proc/'+pid+'/fd', entries=io.readdirSync(root);
    assert.ok(entries.length<=4096);
    const counts={captureJournal:0,exportTemporary:0,exportOutput:0};
    for(const entry of entries){
        assert.match(entry,/^(0|[1-9][0-9]*)$/);
        let target;
        try {target=io.readlinkSync(path.join(root,entry));}
        catch(e){if(e?.code==='ENOENT')continue;throw e;}
        const key=projectPath(target,ownedRoot);
        if(key)++counts[key];
    }
    return counts;
}
async function settledExportOwners(root,identity,expected,read=readCounts) {
    assert.equal(fs.realpathSync(root),root);
    assert.ok(fs.statSync(root).isDirectory());
    assert.equal(expected.length,2);
    assert.notEqual(expected[0].pid,expected[1].pid);
    for(const x of expected)assert.match(x.start,/^[1-9][0-9]*$/);
    assert.deepEqual(await identity(),expected);
    const roles={main:read(expected[0].pid,root),renderer:read(expected[1].pid,root)};
    assert.deepEqual(await identity(),expected);
    for(const counts of Object.values(roles))assert.deepEqual(counts,{
        captureJournal:0,exportTemporary:0,exportOutput:0},'settled owned export descriptor remained open');
    return {roles,source:'proc-fd-main-and-primary-renderer',scope:'settled-owned-journal-temporary-output',
        doesNotMeasureApplicationOwners:true,fullMemoryQualification:false};
}
function assertSettledOwnerReceipt(row) {
    const empty={captureJournal:0,exportTemporary:0,exportOutput:0};
    assert.deepEqual(row,{roles:{main:empty,renderer:empty},
        source:'proc-fd-main-and-primary-renderer',scope:'settled-owned-journal-temporary-output',
        doesNotMeasureApplicationOwners:true,fullMemoryQualification:false});
}
module.exports={projectPath,readCounts,settledExportOwners,assertSettledOwnerReceipt};
