'use strict';
const a=require('node:assert/strict'),test=require('node:test');
const {project,publish}=require('./tree-summary.cjs');
const {stages}=require('./export-recovery-memory.cjs');
const sha='a'.repeat(64), exit={noOwnedChildren:true,driverExit:0,releaseAcceptance:false};
function gui(){
    return {artifactSHA256:sha,normalExit:true,mountReleased:true,releaseAcceptance:false,fullMemoryQualification:false,
        treeComparison:stages.map(stage=>({stage,scope:'stable-owned-main-process-tree-at-two-observations',
            sharedCount:4,appOnlyCount:0,osOnlyCount:1,appOnlyRoles:{},osOnlyClasses:{crashpad:1},
            rss:{sharedRssBytes:4*1048576,osOnlyRssBytes:1048576,rootedTreeRssBytes:5*1048576,sharedPagesMayBeCountedMoreThanOnce:true},
            transientProcessesFullyObserved:false,fullMemoryQualification:false}))};
}
test('projects only allowlisted aggregates, records explicit zero, and emits one notice',()=>{
    const value=gui();value.treeComparison[0].incidental={pid:7291,args:'/sensitive/path'};
    const result=project(value,exit,sha),out=publish(result);
    a.equal(result.rows.length,7);
    a.match(out.markdown,/\| before-capture \| 4 \| 0 \| 1 \| None \| crashpad: 1 \| 4.0 \| 1.0 \| 5.0 \|/);
    a.ok(!out.notice.includes('\n')&&!out.notice.includes('7291')&&!out.notice.includes('/sensitive/path'));
    a.equal(JSON.parse(out.notice.split('::').at(-1)).fullMemoryQualification,false);
});
test('fails closed for different bytes, incomplete closure, duplicate/misordered phases, invented or unsafe counts',()=>{
    a.throws(()=>project(gui(),exit,'b'.repeat(64)));
    a.throws(()=>project(gui(),{...exit,noOwnedChildren:false},sha));
    for(const patch of [
       {stage:stages[1]},{sharedCount:1},{osOnlyCount:2},{osOnlyClasses:{'bad\n::notice::':1}},
       {rss:{...gui().treeComparison[0].rss,rootedTreeRssBytes:1024}},{osOnlyCount:false},{osOnlyCount:-1},{appOnlyCount:65},{transientProcessesFullyObserved:true},
    ]) {const value=gui();Object.assign(value.treeComparison[0],patch);a.throws(()=>project(value,exit,sha));}
});
