'use strict';
const a=require('node:assert/strict'),fs=require('node:fs');
const {runTimedNative}=require('./timed-native-cycle.cjs');
const {clearOwnedCaptures}=require('./repeat-ssh-capture.cjs');
const {attemptRearm,connect,startFixedCommand}=require('./rearm-ui.cjs');
const {setTimeout:sleep}=require('node:timers/promises');
const {drive,driveTimed}=require('./persistent-capture.cjs');
const {linkOnlyCycle}=require('./link-only-cycle.cjs');
const {procSample}=require('./memory-pilot.cjs');
const {observeHelpers}=require('./helper-probe.cjs');
const {parsePss,aggregate}=require('./pss-sample.cjs');
const {checkpointByRole,compareRoleCheckpoints}=require('./role-pss.cjs');
function pressure(){
    const raw=fs.readFileSync('/proc/meminfo','utf8');
    const m=/^MemAvailable:\s+([0-9]+) kB$/m.exec(raw);
    a.ok(m&&Number(m[1])>=1_310_720,'host memory guard');
}
function memoryPss(row){
    let raw;
    a.equal(procSample(row.pid,row.start).start,row.start);
    try {raw=fs.readFileSync('/proc/'+row.pid+'/smaps_rollup','utf8');}
    catch(e){if(!['EACCES','EPERM','ENOENT'].includes(e.code))throw e;}
    a.equal(procSample(row.pid,row.start).start,row.start);
    return {...row,pssBytes:raw===undefined?null:parsePss(raw)};
}
async function runLongNative({app,page,expect,identity,openPeer,stage,workload='capture',profile,work}){
    a.equal(await page.evaluate(()=>typeof globalThis.gc),'undefined');
    const initial=await page.evaluate(()=>window.diagnosticHub.captureStorage({op:'page',limit:10}));
    a.equal(initial.ok,true);a.deepEqual(initial.value.records,[]);a.equal(initial.value.next,null);
    pressure();
    const peer=await openPeer();
    const snapshot=()=>app.evaluate(({app})=>app.getAppMetrics().map(({pid,type,creationTime})=>({pid,type,creationTime})));
    const owners={main:identity.mainPid,renderer:identity.rendererPid};
    let original,known=false,prior=[],navigations=0;
    const onNav=f=>{if(f===page.mainFrame())navigations++;};
    page.on('framenavigated',onNav);
    const linkIo={
        async connect(){await connect(page,expect,peer,known,stage);known=true;},
        async drop(){
            await peer.dropLinkOnly();
            await page.waitForFunction(()=>window.diagnosticHub.automationConnection()==='',undefined,{timeout:10000});
        },
        async disconnect(){
            await page.getByRole('button',{name:'Overview',exact:true}).click({timeout:10000});
            await page.locator('.connection-button[data-connection="connected"]').click({timeout:10000});
            await page.waitForFunction(()=>window.diagnosticHub.automationConnection()==='',undefined,{timeout:10000});
        },
        generation:()=>page.evaluate(()=>window.diagnosticHub.automationConnection()),
        verifyPeer:which=>peer.verifyLinkOnly(which),
        async catalog(){
            const x=await page.evaluate(()=>window.diagnosticHub.captureStorage({op:'page',limit:10}));
            return {ok:x.ok,records:x.value?.records,next:x.value?.next};
        },
        reset:()=>peer.resetLinkOnly(),
        async identity(){
            const ids=await app.evaluate(({BrowserWindow})=>[process.pid,BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId()]);
            a.deepEqual(ids,[identity.mainPid,identity.rendererPid]);
            const [m,r]=ids.map(pid=>pid+'@'+procSample(pid).start);
            return {main:m,renderer:r,mainNavigation:navigations};
        }
    };
    const readback=/^persistent-readback-(ipc|external)$/.exec(workload)?.[1];
    const previewMode=/^persistent-preview-(match|exclude)$/.exec(workload)?.[1];
    const setupMode=/^persistent-setup-(rebuild|reuse|visit)$/.exec(workload)?.[1];
    const scrollMode=/^persistent-heading-(scroll-on|scroll-off)$/.exec(workload)?.[1];
    const scrollFixture=scrollMode?require('./heading-scroll.cjs'):null;
    let scrollProof=null, focusedSteps=0;
    const idleMode=scrollMode?'visit':/^persistent-idle-(visit|review)$/.exec(workload)?.[1];
    const idleHarness=idleMode?require('./idle-seed.cjs'):null;
    const setupWitness=setupMode?require('./reuse-setup.cjs'):null;
    const setupActions=[];
    const heapMode=setupMode||idleMode?'sparse':/^persistent-heap-(quiet|sparse)$/.exec(workload)?.[1];
    const heapProbe=heapMode?require('./renderer-heap-calibration.cjs'):null;
    const heapProbes=[];
    const viewer=['persistent-viewer-live','persistent-viewer-export'].includes(workload);
    const shortCleanup=viewer||Boolean(readback||previewMode||heapMode)||['persistent-cleanup-ui','persistent-cleanup-storage'].includes(workload);
    const series=[];
    const boundaries=new Map();
    const sample=async(label)=>{
        pressure();
        const info=await observeHelpers(snapshot,owners);
        a.ok(info.sampled.some(x=>!x.primary));
        const ids=info.sampled.filter(x=>x.primary).map(x=>[x.pid,x.start]);
        original??=ids;a.deepEqual(ids,original);
        const rows=info.sampled.map(memoryPss), total=aggregate(rows);
        if(label==='measured-baseline'||label==='measured-final'){
            a.equal(boundaries.has(label),false);
            const grouped=checkpointByRole(rows), buckets=Object.values(grouped);
            a.equal(buckets.reduce((n,r)=>n+r.rssBytes,0),total.rssBytes);
            a.equal(buckets.reduce((n,r)=>n+r.observed,0),total.pssObserved);
            a.equal(buckets.reduce((n,r)=>n+r.processes,0),total.processCount);
            if(total.pssBytes!==null)a.equal(buckets.reduce((n,r)=>n+r.pssBytes,0),total.pssBytes);
            boundaries.set(label,grouped);
        }
        if(shortCleanup){
            const groups=checkpointByRole(rows);
            const rolePssBytes=Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,v.pssBytes]));
            a.ok(Object.values(rolePssBytes).every(x=>Number.isSafeInteger(x)&&x>0));
            a.equal(Object.values(rolePssBytes).reduce((x,y)=>x+y),total.pssBytes);
            if((idleHarness?.LABELS??heapProbe?.LABELS??[]).includes(label)){
                stage('renderer-calibration-'+heapMode);
                const renderer=rows.find(row=>row.pid===identity.rendererPid);
                a.ok(renderer&&Number.isSafeInteger(renderer.pssBytes)&&renderer.pssBytes>0);
                const before=renderer.pssBytes;
                const heap=await heapProbe.observe(app,identity,heapMode);
                const after=memoryPss(renderer).pssBytes;
                a.ok(Number.isSafeInteger(after)&&after>0);
                heapProbes.push([label,before,after,heap]);
            }
            return {label,...total,rolePssBytes};
        }
        return {label,...total};
    };
    try{
        if(viewer)return await require('./live-graph-viewer.cjs').run({page,expect,peer,stage,app,rendererPid:identity.rendererPid,
            exportRoot:workload==='persistent-viewer-export'?work:undefined,io:{
            ...linkIo,sample,async catalog(){const x=await linkIo.catalog();a.equal(x.ok,true);a.equal(x.next,null);return x.records;}
        }});
        if(shortCleanup||['persistent-capture','persistent-timed-control','persistent-timed-details'].includes(workload)){
            stage('persistent-connect');
            await linkIo.connect();
            const marker=async(name,fn)=>{stage(name);return await fn();};
            const preview=previewMode?require('./short-preview-ui.cjs'):null;
            const controls=preview?.previewControls(page,expect,previewMode);
            const shown=[];
            const io={
                generation:linkIo.generation, identity:linkIo.identity,
                async catalog(){const x=await linkIo.catalog();a.equal(x.ok,true);a.equal(x.next,null);return x.records;},
                async run(){return marker('persistent-run',async()=>{
                    const command=require('./rearm-capture.cjs').next;
                    const setupAction=setupWitness?.action(setupMode,setupActions.length+1);
                    if(setupAction)stage('persistent-setup-'+setupAction);
                    if(setupAction==='reuse')await setupWitness.runConfigured(page,expect,stage);
                    else if(setupAction==='navigate')await setupWitness.visitConfigured(page,expect,stage);
                    else await startFixedCommand(page,expect,command,stage,controls?{label:preview.LABEL,beforeRun:()=>controls.arm()}:{});
                    try{
                        const pinned=await require('./wait-capture-ready.cjs').waitCaptureReady(page,command);
                        stage('persistent-capture-ready');
                        if(setupWitness){setupWitness.assertCommand(pinned.record,command);setupActions.push(setupAction);}
                        if(idleMode)require('./reuse-setup.cjs').assertCommand(pinned.record,command);
                        if(controls){
                            stage('persistent-preview-witness');
                            const receipt=await require('./paired-readback.cjs').verifyReadback(page,profile,command,pinned,'external');
                            stage('persistent-preview-observe');
                            shown.push(await controls.observe(pinned.record));
                            return receipt;
                        }
                        if(readback||heapMode){
                            stage('persistent-readback-'+(readback??'external'));
                            return await require('./paired-readback.cjs').verifyReadback(page,profile,command,pinned,readback??'external');
                        }
                        return await require('./rearm-capture.cjs').readProductionCapture(page,command);
                    }catch(err){
                        const probe=Promise.all([
                            require('./classify-new-capture.cjs').diagnoseNew(page,command).catch(()=> 'new-probe-invalid'),
                            page.evaluate(()=>{
                                const allowed=[
                                    ['Wait for the selected transport and current collection.','app-collection-busy'],
                                    ['Automation eligibility changed while arming. Arm explicitly to resume.','app-arm-eligibility'],
                                    ['Unable to open SSH automation stream','app-stream-refused'],
                                ];
                                const nodes=Array.from(document.querySelectorAll('[role="alert"]'));
                                return allowed.find(([text])=>nodes.some(n=>n.textContent?.includes(text)))?.[1]??
                                    (nodes.length?'app-other-alert':'app-no-alert');
                            }).catch(()=> 'app-probe-invalid')
                        ]);
                        const result=await Promise.race([probe,sleep(2500).then(()=>['new-probe-invalid','app-probe-invalid'])]);
                        for(const x of [peer.failurePhase(),...result])stage(x);
                        throw err;
                    }
                });},
                async verifyPeer(n,closed){
                    stage(closed?'persistent-after-disconnect':n?'persistent-after-capture':'persistent-before-capture');
                    try{return await peer.verifyPersistent(n,closed,true);}
                    catch(err){stage(peer.persistentPeerPhase(n,closed));throw err;}
                },
                openUi:id=>marker('persistent-open-stored-details',()=>require('./stored-ssh-ui.cjs').controls(page,expect,id,stage).open()),
                clearUi:id=>marker('persistent-close-stored-details',()=>require('./stored-ssh-ui.cjs').controls(page,expect,id,stage).close()),
                deleteOne:id=>{
                    if(controls)return marker('persistent-preview-delete',()=>controls.remove(id));
                    const c=require('./stored-ssh-ui.cjs').controls(page,expect,id,stage);
                    return workload==='persistent-cleanup-storage'?
                        marker('persistent-delete-exact-storage',()=>c.removeViaStorage()):
                        marker('persistent-delete-stored-ui',()=>c.remove());
                },
                settle:()=>sleep(750), sample,
                visit:()=>require('./reuse-setup.cjs').visitStages(page,expect,stage,scrollFixture?async name=>{
                    stage('heading-focus-observation');
                    const expected=name==='Review'?'Review & Run':name;
                    const focusHandle=await page.waitForFunction(({label,step})=>{
                        const node=document.getElementById('automation-guide-title');
                        const state=window[Symbol.for('hub-test-heading-scroll-only')];
                        return !!node&&document.activeElement===node&&node.textContent.trim()===label&&state?.requested===step;
                    },{label:expected,step:focusedSteps+1},{timeout:4000});
                    await focusHandle.dispose();
                    const read=await page.evaluate(scrollFixture.browserScroll,['observe']);
                    a.equal(read.focused,true);a.equal(read.label.trim(),expected);
                    a.equal(read.requested,++focusedSteps);
                    a.equal(read.forwarded,scrollMode==='scroll-on'?focusedSteps:0);
                }:undefined),
                ...(scrollFixture?{
                    async armProbe(){stage('heading-scroll-scope');a.equal(await page.evaluate(scrollFixture.browserScroll,['arm',scrollMode]),true);},
                    async retireProbe(){stage('heading-scroll-restore');scrollProof=await page.evaluate(scrollFixture.browserScroll,['close']);}
                }:{}),
                disconnect:()=>marker('persistent-disconnect',linkIo.disconnect)
            };
            const result=idleHarness?await idleHarness.driveIdleSeed(io,idleMode,{mark:stage}):shortCleanup?await drive(io,3,false):workload==='persistent-capture'?await drive(io):
                await driveTimed(io,{details:workload==='persistent-timed-details',runTiming:runTimedNative});
            a.equal(navigations,0);
            const rolePss=(shortCleanup||workload==='persistent-capture')?null:
                compareRoleCheckpoints(boundaries.get('measured-baseline'),boundaries.get('measured-final'));
            if(controls)a.deepEqual(shown,Array(3).fill(previewMode==='match'));
            if(heapProbe)a.deepEqual(heapProbes.map(x=>x[0]),idleHarness?.LABELS??heapProbe.LABELS);
            return {...result,rolePss,workload,mode:'normal',...(controls?{shown}: {}),...(heapProbe?{heapProbes}: {}),...(setupWitness?{setupActions}: {}),...(scrollFixture?{scrollProof,focusedSteps}: {})};
        }
        const result=await runTimedNative({checkpoint:sample,workload,cycle:async({phase,ordinal})=>{
            pressure();
            stage(phase+'-cycle');
            if(workload==='link-only'){
                const r=await linkOnlyCycle(linkIo,prior);
                prior=r.generations;
                if(phase==='measured'&&ordinal%5===0)series.push(await sample('measured-'+ordinal));
                return {retired:r.retired,captureCatalogEmpty:r.captureCatalogEmpty,
                    transportLossObserved:r.transportLossObserved,distinctGenerations:r.distinctGenerations};
            }
            const r=await attemptRearm({app,page,expect,peer,procSample,identity,mark:stage,
                checkpoint:async name=>stage(name),alreadyTrusted:known});
            a.deepEqual(r.lifecycle,{distinctGenerations:true,sameMainRendererLifetime:true,mainFrameNavigations:0});
            a.deepEqual(r.peer,{originalExecutions:1,recoveredExecutions:1,recoveredBytes:96,retired:true});
            a.deepEqual(r.oldCapture,{completion:'transport-error',bytes:0});
            a.deepEqual(r.newCapture,{completion:'exit',bytes:96});
            await clearOwnedCaptures(page);
            known=true;
            peer.resetAfterVerifiedCycle();
            if(phase==='measured'&&ordinal%5===0)series.push(await sample('measured-'+ordinal));
            return {retired:true,captureReadback:true,ownedRecordsCleared:true};
        }});
        a.equal(boundaries.size,2);
        const rolePss=compareRoleCheckpoints(boundaries.get('measured-baseline'),boundaries.get('measured-final'));
        return {...result,series,rolePss,workload,mode:'normal',fullMemoryQualification:false};
    }finally{page.off('framenavigated',onNav);await peer.close();}
}
module.exports={runLongNative};
