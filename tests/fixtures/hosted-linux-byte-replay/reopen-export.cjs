'use strict';
const a=require('node:assert/strict');
const sha=/^[a-f0-9]{64}$/, id=/^[a-zA-Z0-9_-]{1,128}$/;
function checkCatalog(ids,prior){
    a.ok(id.test(prior.controlId??''));
    a.equal(prior.cycles.length,2);
    const gone=prior.cycles.map(c=>c.result.captureId);
    a.ok(gone.every(i=>id.test(i??''))&&new Set([...gone,prior.controlId]).size===3);
    a.deepEqual(ids,[prior.controlId],'Reopened profile must retain the control alone');
}
function admitReopen(previous,mode,digest){
    a.ok(['normal','forced'].includes(mode)&&sha.test(digest));
    a.equal(previous.artifactSHA256,digest);
    for(const field of ['normalExit','mountReleased','chromiumSandboxEnabled']) a.equal(previous[field],true);
    const prior=previous.repeatedExportPilot;
    a.equal(prior.mode,mode);
    a.match(prior.profileInode,/^[1-9][0-9]*$/);
    a.deepEqual(prior.cycles.map(c=>c.ordinal),[1,2]);
    for(const row of prior.cycles){
        a.equal(row.result.captureDeleted,true);
        a.equal(row.result.exportUnchanged,true);
        a.match(row.result.exportDigest,sha);
    }
    checkCatalog([prior.controlId],prior);
    return prior;
}
module.exports={admitReopen,checkCatalog};
