'use strict';
const test=require('node:test'),a=require('node:assert/strict'),{join}=require('./export-memory-join.cjs');
const {stages}=require('./export-recovery-memory.cjs');
function fixture(){
    const row=(pid,role,primary)=>({pid,role,primary,start:String(pid+100),creationTime:200+pid,rssBytes:2000});
    return {artifact:'a'.repeat(64),asar:'b'.repeat(64),
        failure:{priorExportUnchanged:true,refusedWithNoPartialFile:true,journalRestored:true,
          retryVerified:true,captureDeleted:true,fullMemoryQualification:false},
        phases:{fullMemoryQualification:false,rows:stages.map(stage=>({stage,main:1000,renderer:1500}))},
        helpers:{fullMemoryQualification:false,rows:stages.map(stage=>({stage,
          sampled:[row(20,'main',true),row(21,'renderer',true),row(22,'gpu',false)]}))},
        exit:[0,null],mountReleased:true,sandbox:true};
}
test('joins exact case without giving product approval',()=>{
    const r=join(fixture());a.equal(r.checkpoints,7);
    a.equal(r.caseObserved,'export-failure');a.equal(r.packagedMemoryQualified,false);
    a.equal(r.allOwnersCovered,false);a.equal(r.releaseQualified,false);
});
for(const [title,mutate] of [
    ['not recovered',x=>x.failure.retryVerified=false],
    ['pid reused',x=>x.helpers.rows[3].sampled[0].start='1201'],
    ['mismatched stage order',x=>x.phases.rows.reverse()],
    ['no genuine quit',x=>x.exit=[0,'SIGTERM']],
    ['no helper ownership seen',x=>x.helpers.rows.forEach(r=>r.sampled.pop())],
    ['missing memory measurement',x=>x.phases.rows[0].main=null],
])test(title,()=>{const x=fixture();mutate(x);a.throws(()=>join(x));});
