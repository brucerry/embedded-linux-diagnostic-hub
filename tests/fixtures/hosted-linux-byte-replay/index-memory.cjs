'use strict';
const a=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const {observeHelpers}=require('./helper-probe.cjs');
const {procSample}=require('./memory-pilot.cjs');
const stages=['before-native-capture-access','after-catalog-open','after-content-read','before-native-close'];
const digest=/^[a-f0-9]{64}$/;

function ownersAt(row){
    a.ok(Array.isArray(row.sampled)&&row.sampled.length>=2&&row.sampled.length<=64);
    a.equal(new Set(row.sampled.map(p=>p.pid)).size,row.sampled.length);
    for(const p of row.sampled) {
        a.ok(Number.isSafeInteger(p.pid)&&p.pid>1);
        a.match(p.start,/^[1-9][0-9]*$/);
        a.ok(Number.isFinite(p.creationTime)&&p.creationTime>0);
        a.ok(Number.isSafeInteger(p.rssBytes)&&p.rssBytes>0);
    }
    const ordered=row.sampled.filter(p=>p.primary).sort((l,r)=>l.role.localeCompare(r.role,'en'));
    a.deepEqual(ordered.map(p=>p.role),['main','renderer']);
    return ordered.map(p=>[p.role,p.pid,p.start,p.creationTime]);
}
function validate(rows){
    a.deepEqual(rows.map(row=>row.stage),stages);
    a.equal(rows[0].elapsedMs,0);
    let prior;
    rows.forEach((row,i)=>{
        a.ok(Number.isSafeInteger(row.elapsedMs)&&row.elapsedMs>=0&&row.elapsedMs<=90_000);
        if(i)a.ok(row.elapsedMs>=rows[i-1].elapsedMs);
        const next=ownersAt(row);
        if(prior)a.deepEqual(next,prior,'Primary process identity changed within a launch.');
        prior=next;
    });
    a.ok(rows.some(x=>x.sampled.some(p=>!p.primary)),'No app-reported helper observed.');
    return prior;
}
function start(owners,snapshot,sample=procSample,now=()=>performance.now()){
    const base=now(), rows=[];
    return {
      async checkpoint(stage){
        a.equal(stage,stages[rows.length]);
        const scope=await observeHelpers(snapshot,owners,sample);
        rows.push({stage,elapsedMs:rows.length?Math.round(now()-base):0,sampled:scope.sampled});
      },
      finish(){
        validate(rows);
        return {kind:'native-index-launch-memory',scope:'electron-reported-app-processes',
          stages:rows,allDescendantsMeasured:false,reviewedLimitsApplied:false};
      },
    };
}
function join({image,asar,cycles}){
    a.match(image,digest);a.match(asar,digest);
    a.deepEqual(cycles.map(c=>[c.receipt.phase,c.ordinal]),[['seed',0],['reopen',1],['reopen',2]]);
    const launches=new Set();
    let prior;
    for(const c of cycles){
        const {receipt:r,closure}=c;
        a.equal(r.artifactSHA256,image);a.equal(r.asarSHA256,asar);
        a.ok([r.normalExit,r.mountReleased,r.chromiumSandboxEnabled].every(v=>v===true));
        a.equal(closure.driverExit,0);a.equal(closure.noOwnedChildren,true);
        a.equal(r.indexMemory.kind,'native-index-launch-memory');a.equal(r.indexMemory.scope,'electron-reported-app-processes');
        a.equal(r.indexMemory.allDescendantsMeasured,false);a.equal(r.indexMemory.reviewedLimitsApplied,false);
        const current=validate(r.indexMemory.stages);
        for(const who of current){
            const identity=who.slice(1).join('/');
            a.ok(!launches.has(identity),'One PID lifetime cannot witness multiple launches.');
            launches.add(identity);
        }
        a.match(r.profileInode,/^[1-9][0-9]*$/);
        if(prior){
            a.equal(r.profileInode,prior.profileInode);
            a.equal(r.ordinal,c.ordinal);
            a.equal(r.bytesRead,1024*1024);
            for(const k of ['staleRemoved','oneNewIndex','newIndexRemovedOnClose','contentUnchanged','profileReused'])
                a.equal(r[k],true);
        } else {prior=r;}
    }
    return {kind:'exact-appimage-native-index-rebuild-memory-slice',appImageSha256:image,asarSha256:asar,
        observedLaunches:3,staleRebuilds:2,cleanExits:3,checkpoints:cycles.length*stages.length,
        primaryStableWithinLaunch:true,electronHelpersObserved:true,allDescendantsMeasured:false,
        browserVersionchangeQualified:false,reviewedLimitsApplied:false,packagedMemoryQualified:false,releaseQualified:false};
}
module.exports={start,join,validate,stages};
