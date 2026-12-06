'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {verifyScope,stages}=require('./export-family.cjs');
const receipt=()=>stages.map((stage,i)=>({stage,elapsedMs:i,sampled:
    ['main','renderer','utility'].map((role,j)=>({role,pid:30+j,start:String(330+j),creationTime:100+j,primary:j<2,rssBytes:700}))}));
test('bind exact memory phases and app-owned roles without qualifying whole soak',()=>{
    const result=verifyScope(receipt());
    a.equal(result.checkpoints,7);a.equal(result.helpersObserved,true);a.equal(result.releaseQualified,false);
    a.equal(result.packagedMemoryQualified,false);
    for(const change of [r=>r.pop(),r=>r[2].sampled[0].start='666',r=>r[3].elapsedMs=-1,r=>r.forEach(x=>x.sampled.pop())]){
        const r=receipt();change(r);a.throws(()=>verifyScope(r));
    }
});
