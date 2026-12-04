'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {project,publish}=require('./settled-summary.cjs');
const sha='a'.repeat(64), closure={driverExit:0,noOwnedChildren:true,releaseAcceptance:false};
const fixture=()=>({artifactSHA256:sha,normalExit:true,mountReleased:true,releaseAcceptance:false,
    settledRecovery:{kind:'packaged-settled-export-recovery',sameMainAndRenderer:true,sharedPagesMayBeCountedMoreThanOnce:true,
        fullMemoryQualification:false,reviewedLimitsApplied:false,transientProcessesFullyObserved:false,
        rows:[0,1,2,3].map(ordinal=>({ordinal,idleMs:10000,sharedCount:4,osOnlyCount:3,appOnlyCount:0,
            sharedRssBytes:4*1048576,osOnlyRssBytes:1048576,rootedTreeRssBytes:5*1048576,privatePath:'/unused'}))}});
test('publishes idle RSS without private fields and rejects inconsistent receipts',()=>{
    const r=publish(project(fixture(),closure,sha));
    a.match(r.txt,/\| 3 \| 10000 \| 5.0 \| 1.0 \|/);
    a.ok(!r.notice.includes('/unused'));
    a.throws(()=>project(fixture(),{...closure,noOwnedChildren:false},sha));
    for(const update of [{ordinal:99},{idleMs:1},{osOnlyRssBytes:0},{rootedTreeRssBytes:1}]){
        const f=fixture();Object.assign(f.settledRecovery.rows[2],update);a.throws(()=>project(f,closure,sha));
    }
});
