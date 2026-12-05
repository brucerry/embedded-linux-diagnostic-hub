'use strict';
const a=require('node:assert/strict'),fs=require('node:fs');
const {project}=require('./native-family-summary.cjs'),{read}=require('./settled-summary.cjs'),{admit,compare}=require('./main-memory.cjs');
function pair(sampled, sampledExit, control, controlExit, artifact){
    const s=project(sampled,sampledExit,artifact,true),c=project(control,controlExit,artifact,true);
    const sa=sampled.timedAdmission.before,ca=control.timedAdmission.before;
    a.notDeepEqual([sa.pid,sa.startTick],[ca.pid,ca.startTick],'main identity reused between arms');
    a.equal(sa.executableSha256,ca.executableSha256);
    a.equal(c.cycles,s.cycles);
    a.equal(control.nativeFamilyDiagnostic.mainHeapSamples,undefined,'control recorded heap');
    const heap=sampled.nativeFamilyDiagnostic.mainHeapSamples;
    a.deepEqual(heap?.map(x=>x.cycle),[0,3]);
    const counters=heap.map((x,i)=>{
        a.deepEqual(Object.keys(x).sort(),['counters','cycle','heapAtMs','pssAtMs']);
        a.equal(x.pssAtMs,s.measurements[i?3:0][1]);
        a.ok(Number.isSafeInteger(x.heapAtMs)&&x.heapAtMs>=x.pssAtMs&&x.heapAtMs-x.pssAtMs<=3000);
        return admit({pid:sa.pid,...x.counters},sa.pid);
    });
    const main=(arm,i)=>arm.roleSamples[i][1][2];
    const delta=compare(main(s,0),main(s,3),counters[0],counters[1]);
    a.ok([main(c,0),main(c,3)].every(n=>Number.isSafeInteger(n)&&n>0));
    return {kind:'linux-main-heap-paired-smoke',appImageSha:s.appImageSha,asarSha:s.asarSha,
        cyclesEach:s.cycles,controlMainAnonPssDelta:main(c,3)-main(c,0),...delta,
        settledBracketOnly:true,reviewedLimitsApplied:false,fullMemoryQualification:false};
}
if(require.main===module){
    const [s,se,c,ce,sha,...other]=process.argv.slice(2);a.equal(other.length,0);
    const r=pair(read(s),read(se),read(c),read(ce),sha);
    const out=JSON.stringify(r);
    a.ok(Buffer.byteLength(out)<=2048&&!/[%\r\n]/.test(out));
    console.log('::notice title=Hub paired Linux main memory smoke::'+out);
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,out+'\n');
}
module.exports={pair};
