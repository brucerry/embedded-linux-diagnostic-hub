'use strict';
const a=require('node:assert/strict'),fs=require('node:fs');
const {performance}=require('node:perf_hooks');
const {procSample}=require('./memory-pilot.cjs');
const {parsePss}=require('./pss-sample.cjs');
const {observeHelpers}=require('./helper-probe.cjs');
const {checkpointByRole,compareRoleCheckpoints}=require('./role-pss.cjs');
const phases=['before-save','held-write','settled-no-partial','retry-verified','capture-deleted','pre-close'];
const roleNames=['main','renderer','helpers'];

function readPss(row){
    a.equal(procSample(row.pid,row.start).start,row.start);
    let raw;
    try {raw=fs.readFileSync('/proc/'+row.pid+'/smaps_rollup','utf8');}
    catch(e){if(!['EACCES','EPERM','ENOENT'].includes(e.code))throw e;}
    a.equal(procSample(row.pid,row.start).start,row.start);
    return {...row,pssBytes:raw===undefined?null:parsePss(raw)};
}

function startResultsMemory({snapshot,owners,observe=observeHelpers,sample=readPss,clock=()=>performance.now()}){
    const checkpoints=[], observed=[];
    const start=clock();
    let finishing=false;
    return {
        async checkpoint(phase){
            a.ok(!finishing && phase===phases[checkpoints.length],'Unexpected Results memory phase');
            const info=await observe(snapshot,owners);
            const roles=checkpointByRole(info.sampled.map(sample));
            a.ok(roles.helpers.processes>0,'No Electron helper observed');
            if(observed.length)compareRoleCheckpoints(observed[0],roles);
            const elapsedMs=Math.round(clock()-start);
            a.ok(Number.isSafeInteger(elapsedMs)&&elapsedMs>=0&&elapsedMs<=120000);
            if(checkpoints.length) a.ok(elapsedMs>=checkpoints.at(-1).elapsedMs);
            const counts=Object.fromEntries(roleNames.map(name=>{
                const {processes,observed,rssBytes,pssBytes}=roles[name];
                return [name,{processes,observed,rssBytes,pssBytes}];
            }));
            checkpoints.push({phase,elapsedMs,roles:counts});
            observed.push(roles);
        },
        finish(){
            a.deepEqual(checkpoints.map(x=>x.phase),phases);
            finishing=true;
            return {checkpoints,comparison:compareRoleCheckpoints(observed[0],observed.at(-1)),
                gc:'normal',independentShutdownRequired:true,reviewedLimitsApplied:false,fullMemoryQualification:false};
        },
    };
}
module.exports={startResultsMemory,phases,readPss};
