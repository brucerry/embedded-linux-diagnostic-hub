'use strict';
const a=require('node:assert/strict');
const {stages}=require('./export-recovery-memory.cjs');

function join({artifact, asar, failure, phases, helpers, exit, mountReleased, sandbox}) {
    a.match(artifact,/^[0-9a-f]{64}$/);
    a.match(asar,/^[0-9a-f]{64}$/);
    a.deepEqual(exit,[0,null]);
    a.equal(mountReleased,true); a.equal(sandbox,true);
    for (const key of ['priorExportUnchanged','refusedWithNoPartialFile','journalRestored','retryVerified','captureDeleted'])
        a.equal(failure[key],true,key);
    a.equal(failure.fullMemoryQualification,false);
    a.equal(phases.fullMemoryQualification,false);
    a.equal(helpers.fullMemoryQualification,false);
    a.deepEqual(phases.rows.map(x=>x.stage),stages);
    a.deepEqual(helpers.rows.map(x=>x.stage),stages);
    let persistent; let helperCount=0;
    for(const [i,row] of helpers.rows.entries()){
        a.ok(Array.isArray(row.sampled) && row.sampled.length>=2 && row.sampled.length<=64);
        a.equal(new Set(row.sampled.map(s=>s.pid)).size,row.sampled.length);
        const primary=row.sampled.filter(x=>x.primary)
            .sort((x,y)=>x.role.localeCompare(y.role,'en'));
        a.deepEqual(primary.map(x=>x.role),['main','renderer']);
        for(const p of row.sampled){
            a.ok(Number.isSafeInteger(p.pid)&&p.pid>1);
            a.match(p.start,/^[1-9][0-9]*$/);
            a.ok(Number.isFinite(p.creationTime)&&p.creationTime>0);
            a.ok(Number.isSafeInteger(p.rssBytes)&&p.rssBytes>0);
        }
        for (const p of primary)
            a.ok(Number.isSafeInteger(phases.rows[i][p.role])&&phases.rows[i][p.role]>0);
        const identity=primary.map(p=>[p.role,p.pid,p.start,p.creationTime]);
        if(persistent) a.deepEqual(identity,persistent,'primary owner changed across recovery');
        else persistent=identity;
        helperCount=Math.max(helperCount,row.sampled.length-2);
    }
    a.ok(helperCount>0,'no app-reported helper observed');
    // The two samplers are sequential, not an atomic RSS snapshot. Retaining
    // both observations does not prove bytes are released or every owner is closed.
    return {kind:'same-package-export-failure-recovery-memory-slice',artifact,asar,
       caseObserved:'export-failure',checkpoints:stages.length,helpersObserved:true,
       primaryIdentityStable:true,normalExitObserved:true,allOwnersCovered:false,
       packagedMemoryQualified:false,releaseQualified:false};
}
module.exports={join};
