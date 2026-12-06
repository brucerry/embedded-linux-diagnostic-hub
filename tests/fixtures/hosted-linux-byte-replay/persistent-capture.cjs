'use strict';
const a=require('node:assert/strict');
const {next}=require('./rearm-capture.cjs');
const idRE=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function auditCatalog(rows,seen){
    a.equal(rows.length,1);
    const row=rows[0];
    a.ok(idRE.test(row.id)&&!seen.has(row.id));
    a.equal(row.header.transport,'ssh');
    a.equal(row.header.command,next);
    a.equal(row.state,'complete');
    a.equal(row.committedBytes,96);
    a.equal(row.pendingObservation,null);
    return row.id;
}
async function drive({generation,identity,catalog,run,verifyPeer,openUi,clearUi,deleteOne,settle,sample,disconnect},count=3,details=true){
    a.equal(count,3);a.equal(typeof details,"boolean");
    const token=await generation(), owners=await identity(), seen=new Set(), samples=[];
    a.match(token,/^.{1,128}$/);
    const unchanged=async()=>{
        a.equal(await generation(),token);
        a.deepEqual(await identity(),owners);
    };
    a.deepEqual(await catalog(),[]);
    a.equal(await verifyPeer(0,false),true);
    samples.push(await sample('connected-empty'));
    for(let i=1;i<=count;i++){
        await unchanged();
        a.deepEqual(await catalog(),[]);
        a.deepEqual(await run(),{completion:'exit',bytes:96});
        a.equal(await verifyPeer(i,false),true);
        const id=auditCatalog(await catalog(),seen);
        seen.add(id);
        samples.push(await sample('stored-'+i));
        if(details){
            a.equal(await openUi(id),true);
            samples.push(await sample('ui-open-'+i));
            a.equal(await clearUi(id),true);
            a.equal(auditCatalog(await catalog(),new Set()),id);
            samples.push(await sample('ui-cleared-'+i));
        }
        a.equal(await deleteOne(id),true);
        a.deepEqual(await catalog(),[]);
        await settle();
        await unchanged();
        samples.push(await sample('storage-cleared-'+i));
    }
    await disconnect();
    a.equal(await generation(),'');
    a.deepEqual(await identity(),owners);
    a.equal(await verifyPeer(count,true),true);
    return {connectionGenerations:1,completedCaptures:count,verifiedBytes:96*count,uiCleared:details,storageCleared:true,
        retired:true,samples,fullMemoryQualification:false,reviewedLimitsApplied:false};
}
async function driveTimed({generation,identity,catalog,run,verifyPeer,openUi,clearUi,deleteOne,settle,sample,disconnect},
    {details,runTiming}){
    a.equal(typeof details,'boolean');
    const token=await generation(),owners=await identity(),seen=new Set();
    a.match(token,/^.{1,128}$/);
    const unchanged=async()=>{a.equal(await generation(),token);a.deepEqual(await identity(),owners);};
    a.deepEqual(await catalog(),[]);
    a.equal(await verifyPeer(0,false),true);
    let completed=0;
    const timing=await runTiming({checkpoint:sample,cycle:async()=>{
        a.ok(completed<182);
        await unchanged();a.deepEqual(await catalog(),[]);
        a.deepEqual(await run(),{completion:'exit',bytes:96});
        a.equal(await verifyPeer(++completed,false),true);
        const id=auditCatalog(await catalog(),seen);seen.add(id);
        if(details){
            a.equal(await openUi(id),true);
            a.equal(await clearUi(id),true);
            a.equal(auditCatalog(await catalog(),new Set()),id);
        }
        a.equal(await deleteOne(id),true);
        a.deepEqual(await catalog(),[]);
        await settle();await unchanged();
        return {retired:true,captureReadback:true,ownedRecordsCleared:true};
    }});
    a.equal(completed,timing.warmupCycles+timing.measuredCycles);
    await disconnect();
    a.equal(await generation(),'');
    a.deepEqual(await identity(),owners);
    a.equal(await verifyPeer(completed,true),true);
    return {...timing,connectionGenerations:1,completedCaptures:completed,verifiedBytes:96*completed,
        detailsOpened:details?completed:0,storageCleared:true,retired:true};
}
module.exports={drive,driveTimed,auditCatalog};
