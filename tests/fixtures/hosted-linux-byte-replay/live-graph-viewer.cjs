'use strict';
const a=require('node:assert/strict');
const {setTimeout:sleep}=require('node:timers/promises');
const {connect,startFixedCommand}=require('./rearm-ui.cjs');
const {next,readProductionCapture}=require('./rearm-capture.cjs');
const {waitCaptureReady}=require('./wait-capture-ready.cjs');
const T=5000;
const phases=['held-before','open-button','closed-button','open-escape','closed-escape','completed'];
function held({catalog,generation,owner,channel,workers}){
    a.ok(typeof generation==='string'&&generation.length>0);
    a.ok(Number.isSafeInteger(channel)&&channel>0);
    a.ok(owner.main&&owner.renderer);a.equal(owner.mainNavigation,0);
    a.equal(workers,0);a.equal(catalog.length,1);
    const [row]=catalog;
    a.ok(typeof row.id==='string'&&row.id.length>0);
    a.equal(row.header.command,next);a.equal(row.header.transport,'ssh');
    a.equal(row.state,'active');
    a.equal(row.committedBytes,0);a.equal(row.committedFrames,0);a.equal(row.observations,0);
    a.equal(row.observedBytes,null,'Final observed byte count is unavailable while active');
    a.equal(row.finalizedAt,null);a.equal(row.pendingObservation,null);
    return {capture:row.id,generation,owner,channel};
}
async function run({page,expect,peer,stage,io,app,exportRoot,rendererPid}){
    stage('viewer-connect');await connect(page,expect,peer,false,stage);
    a.deepEqual(await io.catalog(),[]);
    let workerStarts=0, admittedWorkers=0, exports=[];
    const started=()=>workerStarts++;
    page.on('worker',started);
    try{
        peer.armViewer();
        stage('viewer-command-start');await startFixedCommand(page,expect,next,stage);
        const channel=await peer.verifyViewerHeld();
        const deadline=Date.now()+T;
        let catalog;
        do{
            catalog=await io.catalog();if(catalog.length===1)break;
            a.equal(catalog.length,0);
            await sleep(30);
        }while(Date.now()<deadline);
        const flow=page.getByRole('region',{name:'Automation',exact:true});
        const trigger=flow.getByRole('button',{name:'Show flow',exact:true});
        const dialog=page.getByRole('dialog',{name:'Automation flow',exact:true});
        const cancel=flow.getByRole('button',{name:'Cancel run',exact:true});
        const observe=async which=>{
            stage(which);
            stage('viewer-held-peer');
            a.equal(await peer.verifyViewerHeld(),channel);
            stage('viewer-held-identity');
            const owner=await io.identity();
            stage('viewer-held-capture');
            const fact=held({catalog:await io.catalog(),generation:await io.generation(),
                owner,channel,workers:workerStarts-admittedWorkers});
            stage('viewer-held-memory');
            return {fact,sample:await io.sample(which)};
        };
        const first=await observe(phases[0]),samples=[first.sample];
        let viewIdentity;
        for(const [index,close] of ['button','escape'].entries()){
            await expect(cancel).toBeEnabled({timeout:T});
            await trigger.focus({timeout:T});
            await trigger.click({timeout:T});
            await expect(dialog).toBeVisible({timeout:T});
            await expect(dialog.locator('.flow-kind')).toHaveText('Active snapshot',{timeout:T});
            await expect(dialog.locator('[data-flow-node]')).toHaveCount(1,{timeout:T});
            const current=(await dialog.locator('.flow-identity').innerText({timeout:T})).trim();
            a.ok(current.length>0); viewIdentity??=current;a.equal(current,viewIdentity);
            const open=await observe(phases[1+index*2]);a.deepEqual(open.fact,first.fact);samples.push(open.sample);
            if(index===0&&exportRoot)exports=await require('./graph-export-worker.cjs').runExports({
                app,page,expect,dialog,stage,root:exportRoot,rendererPid,
                observe:async format=>{
                    ++admittedWorkers;
                    stage('graph-held-'+format);
                    a.equal(await peer.verifyViewerHeld(),channel);
                    const fact=held({catalog:await io.catalog(),generation:await io.generation(),
                        owner:await io.identity(),channel,workers:workerStarts-admittedWorkers});
                    a.deepEqual(fact,first.fact);
                },
            });
            if(close==='button')await dialog.getByRole('button',{name:'Close dialog',exact:true}).click({timeout:T});
            else await page.keyboard.press('Escape');
            await expect(dialog).toHaveCount(0,{timeout:T});
            await expect(trigger).toBeFocused({timeout:T});
            const closed=await observe(phases[2+index*2]);a.deepEqual(closed.fact,first.fact);samples.push(closed.sample);
        }
        stage('viewer-release-output');await peer.releaseViewer();
        const ready=await waitCaptureReady(page,next);
        a.equal(ready.record.id,first.fact.capture);
        const read=await readProductionCapture(page,next);
        a.deepEqual(read,{completion:'exit',bytes:96});
        a.equal(await peer.verifyPersistent(1,false,true),true);
        a.equal(workerStarts,exportRoot?3:0);
        a.deepEqual(await io.identity(),first.fact.owner);
        samples.push(await io.sample(phases[5]));
        const deleted=await page.evaluate(id=>window.diagnosticHub.captureStorage({op:'delete',id}),first.fact.capture);
        a.equal(deleted.ok,true);a.deepEqual(await io.catalog(),[]);
        stage('viewer-peer-disconnect');await io.disconnect();
        a.equal(await peer.verifyPersistent(1,true,true),true);
        return {workload:exportRoot?'persistent-viewer-export':'persistent-viewer-live',mode:'normal',completedCaptures:1,verifiedBytes:96,
            closes:['button','escape'],viewStable:true,heldSameCapture:true,focusRestored:true,
            workerStarts,exports,storageCleared:true,retired:true,samples,fullMemoryQualification:false};
    }finally{page.off('worker',started);}
}
function audit({gui,closure},{image,asar,withExports=false}){
    for(const h of [image,asar])a.match(h,/^[a-f0-9]{64}$/);
    a.equal(gui.artifactSHA256,image);a.equal(gui.asarSHA256,asar);
    for(const k of ['normalExit','mountReleased','chromiumSandboxEnabled'])a.equal(gui[k],true);
    a.equal(gui.releaseAcceptance,false);a.equal(closure.noOwnedChildren,true);a.equal(closure.driverExit,0);
    const p=gui.timedSshEvidence;
    a.equal(p.workload,withExports?'persistent-viewer-export':'persistent-viewer-live');a.equal(p.mode,'normal');
    a.equal(p.completedCaptures,1);a.equal(p.verifiedBytes,96);a.equal(p.workerStarts,withExports?3:0);
    if(withExports){
        a.deepEqual(p.exports.map(x=>x.format),['svg','png','pdf']);
        for(const x of p.exports){
            a.equal(x.workerClosed,true);a.match(x.sha256,/^[0-9a-f]{64}$/);
            a.ok(Number.isSafeInteger(x.bytes)&&x.bytes>=32&&x.bytes<=8*1024*1024);
        }
    }
    a.deepEqual(p.closes,['button','escape']);
    for(const k of ['viewStable','heldSameCapture','focusRestored','storageCleared','retired'])a.equal(p[k],true);
    a.equal(p.fullMemoryQualification,false);a.deepEqual(p.samples.map(x=>x.label),phases);
    const readings=p.samples.map(x=>{
        const roles=['main','renderer','helpers'].map(role=>x.rolePssBytes[role]);
        a.ok(roles.every(n=>Number.isSafeInteger(n)&&n>0));
        a.equal(x.pssObserved,x.processCount);a.ok(x.processCount>=3);
        a.equal(x.pssBytes,roles.reduce((x,y)=>x+y,0));return [x.label,...roles];
    });
    return {image,asar,closes:p.closes,captures:1,bytes:96,workerStarts:p.workerStarts,...(withExports?{exports:p.exports}:{}),focusRestored:true,
        cleanExit:true,columns:['phase','mainPssBytes','rendererPssBytes','helperPssBytes'],readings,
        fullMemoryQualification:false,releaseQualified:false};
}
module.exports={run,audit,held,phases};
