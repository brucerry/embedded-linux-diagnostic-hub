'use strict';
const a=require('node:assert/strict'),test=require('node:test'),{EventEmitter}=require('node:events');
const {inspect,workerWatch,checkWorkers}=require('./graph-export-worker.cjs');
const {audit,phases}=require('./live-graph-viewer.cjs');
test('requires bounded typed file and correct per-format signatures',()=>{
    const png=Buffer.alloc(48);Buffer.from('89504e470d0a1a0a0000000d49484452','hex').copy(png);
    png.writeUInt32BE(320,16);png.writeUInt32BE(240,20);
    const file={
        svg:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><text>hub-fixture-rearm-new</text></svg>'),
        png,pdf:Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n')
    };
    for(const [f,x] of Object.entries(file)){
        const n='automation-flow-active.'+f;
        a.equal(inspect(f,n,x).format,f);a.throws(()=>inspect(f,'wrong.'+f,x));
        a.throws(()=>inspect(f,n,Buffer.alloc(80)));
    }
    a.throws(()=>inspect('svg','automation-flow-active.svg',Buffer.from('<svg><script></script><text>hub-fixture-rearm-new</text></svg>')));
});
test('only observed close of the same packaged worker counts',()=>{
    const page=new EventEmitter(), worker=new EventEmitter();
    let live=[worker];page.workers=()=>live;
    worker.url=()=> 'app://hub/assets/export.worker-frozen123.js';
    const w=workerWatch(page);
    page.emit('worker',worker);
    a.throws(()=>checkWorkers(page,w,0,1,'app://hub/index.html'));
    worker.emit('close');a.throws(()=>checkWorkers(page,w,0,1,'app://hub/index.html'));
    live=[];a.doesNotThrow(()=>checkWorkers(page,w,0,1,'app://hub/index.html'));
    a.throws(()=>checkWorkers(page,w,0,1,'app://other/index.html'));
    a.throws(()=>checkWorkers(page,w,0,2,'app://hub/index.html'));
    w.dispose();a.equal(page.listenerCount('worker'),0);
});
test('final join refuses late worker, duplicate format and unverified shutdown',()=>{
    const digest='a'.repeat(64), source=['svg','png','pdf'];
    const closure={noOwnedChildren:true,driverExit:0};
    const p={workload:'persistent-viewer-export',mode:'normal',completedCaptures:1,verifiedBytes:96,
        workerStarts:3,closes:['button','escape'],viewStable:true,heldSameCapture:true,focusRestored:true,
        storageCleared:true,retired:true,fullMemoryQualification:false,
        exports:source.map(format=>({format,sha256:digest,bytes:80,workerClosed:true})),
        samples:phases.map(label=>({label,rolePssBytes:{main:1,renderer:2,helpers:3},pssBytes:6,processCount:3,pssObserved:3}))};
    const gui={artifactSHA256:digest,asarSHA256:digest,normalExit:true,mountReleased:true,
        chromiumSandboxEnabled:true,releaseAcceptance:false,timedSshEvidence:p}, opt={image:digest,asar:digest,withExports:true};
    a.equal(audit({gui,closure},opt).exports.length,3);
    p.exports[1].workerClosed=false;a.throws(()=>audit({gui,closure},opt));p.exports[1].workerClosed=true;
    p.exports[1].format='svg';a.throws(()=>audit({gui,closure},opt));p.exports[1].format='png';
    a.throws(()=>audit({gui,closure:{...closure,noOwnedChildren:false}},opt));
});
