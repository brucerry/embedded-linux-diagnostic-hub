'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {start,join,stages}=require('./index-memory.cjs');
test('observer binds both process lifetimes and retains actual helper measurements',async()=>{
    const roles=['Browser','Tab','Utility'];
    const pids=[30,31,32];
    const snapshot=async()=>pids.map((pid,i)=>({pid,type:roles[i],creationTime:123+i}));
    const sample=pid=>({start:String(pid*4),rssBytes:pid*32});
    let clock=0;
    const measure=start({main:30,renderer:31},snapshot,sample,()=>clock++);
    for(const s of stages)await measure.checkpoint(s);
    const result=measure.finish();
    a.equal(result.stages.length,4);
    a.equal(result.stages[0].sampled[2].role,'utility');
});
const h='a'.repeat(64);
function data(){
    return {image:h,asar:h,cycles:[0,1,2].map(n=>({
        ordinal:n,closure:{driverExit:0,noOwnedChildren:true},receipt:{
            phase:n?'reopen':'seed',ordinal:n,artifactSHA256:h,asarSHA256:h,normalExit:true,mountReleased:true,chromiumSandboxEnabled:true,
            profileInode:'8',bytesRead:1024*1024,staleRemoved:true,oneNewIndex:true,newIndexRemovedOnClose:true,contentUnchanged:true,profileReused:true,
            indexMemory:{kind:'native-index-launch-memory',scope:'electron-reported-app-processes',allDescendantsMeasured:false,reviewedLimitsApplied:false,
                stages:stages.map((stage,i)=>({stage,elapsedMs:i,sampled:['main','renderer','utility'].map((role,j)=>({
                  role,pid:30+n*5+j,primary:j<2,start:String(200+n*10+j),creationTime:400+n*10+j,rssBytes:1048576
                }))}))},
        }
    }))};
}
test('join requires three isolated launches and refuses qualification',()=>{
    const x=join(data());a.equal(x.cleanExits,3);a.equal(x.packagedMemoryQualified,false);
    a.equal(x.browserVersionchangeQualified,false);a.equal(x.staleRebuilds,2);
});
test('join fails on drift, synthetic aliases and missing evidence',()=>{
    for(const bad of [
        x=>x.cycles[2].closure.noOwnedChildren=false,
        x=>x.cycles.pop(),
        x=>x.cycles[1].receipt.artifactSHA256='c'.repeat(64),
        x=>x.cycles[1].receipt.indexMemory.stages[1].sampled[0].start='700',
        x=>x.cycles[2].receipt.indexMemory.stages=x.cycles[1].receipt.indexMemory.stages,
        x=>x.cycles[1].receipt.profileInode='9',
        x=>x.cycles[2].receipt.contentUnchanged=false,
        x=>x.cycles[2].receipt.indexMemory.stages.forEach(s=>s.sampled.pop()),
    ]){const x=data();bad(x);a.throws(()=>join(x));}
});
