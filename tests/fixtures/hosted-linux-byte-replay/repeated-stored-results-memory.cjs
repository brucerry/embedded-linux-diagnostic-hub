'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {prepareResults,runResultsCancel}=require('./results-export-cancel-pilot.cjs');
const {observeHelpers}=require('./helper-probe.cjs');
const {readPss}=require('./results-memory-preflight.cjs');
const {checkpointByRole,compareRoleCheckpoints}=require('./role-pss.cjs');
const schedule=Object.freeze(['normal','cancel','enospc','normal','enospc','cancel','normal']);
const roles=['main','renderer','helpers'];
const {runTimedSaves,runFirstWarmupSlot,plan}=require('./normal-save-timing.cjs');
const {runFullDurationSaves,runFullDurationProbe}=require('./full-duration-save-timing.cjs');
const pairedBlock=['normal','cancel','enospc','normal','enospc','cancel'];
const mixedMeasured=Object.freeze([...pairedBlock,...pairedBlock,...pairedBlock,'normal','normal']);
function timedMode(timing,ordinal,phase){
    a.ok(timing==='normal'||timing==='mixed');
    a.ok(Number.isSafeInteger(ordinal)&&ordinal>=1&&ordinal<=plan.warmupCycles+plan.measuredCycles);
    a.equal(phase,ordinal<=plan.warmupCycles?'warmup':'measured');
    return timing==='mixed'&&phase==='measured'?mixedMeasured[ordinal-plan.warmupCycles-1]:'normal';
}
function byMode(deltas,modes){
    a.equal(deltas.length,modes.length);
    a.ok(deltas.every(x=>x===null||Number.isSafeInteger(x)));
    a.ok(modes.every(x=>['normal','cancel','enospc'].includes(x)));
    return Object.fromEntries(['normal','cancel','enospc'].map(mode=>{
        const rows=deltas.filter((x,i)=>modes[i]===mode);
        const sum=rows.includes(null)?null:rows.reduce((a,b)=>a+b,0);
        a.ok(sum===null||Number.isSafeInteger(sum));
        return [mode,{cycles:rows.length,comparables:rows.filter(x=>x!==null).length,pssDeltaBytes:sum}];
    }));
}

function summarize(rows){
    a.deepEqual(rows.map(x=>x.mode),['baseline',...schedule]);
    return rows.slice(1).map((row,i)=>{
        const change=compareRoleCheckpoints(rows[i].sample,row.sample).roles;
        const sums=roles.map(k=>change[k].pssDeltaBytes);
        return {cycle:i+1,mode:row.mode,pssDeltaBytes:sums.some(x=>x===null)?null:sums.reduce((a,b)=>a+b,0),
            roles:Object.fromEntries(roles.map(k=>[k,change[k].pssDeltaBytes]))};
    });
}

async function runRepeatedResults(args){
    const {app,page,expect,identity,work,stage,timed=false,firstSlot=false,fullMode=null,fullProbe=false,forceGc=null}=args;
    a.ok(!firstSlot||!timed);
    a.ok(fullMode===null||(['normal','forced'].includes(fullMode)&&!firstSlot&&!timed));
    a.equal(typeof forceGc,fullMode==='forced'?'function':'object');
    a.equal(await page.evaluate(()=>typeof globalThis.gc),fullMode==='forced'?'function':'undefined');
    if(fullMode) a.equal(await app.evaluate(()=>typeof globalThis.gc),fullMode==='forced'?'function':'undefined');
    const initial=await page.evaluate(()=>window.diagnosticHub.captureStorage({op:'page',limit:10}));
    a.equal(initial.ok,true);a.deepEqual(initial.value.records,[]);a.equal(initial.value.next,null);
    stage('series-seed');
    const series=await prepareResults(args);
    await series.results.getByLabel('Export format',{exact:true}).selectOption('json',{timeout:4000});
    const catalog=()=>page.evaluate(()=>window.diagnosticHub.captureStorage({op:'page',limit:10}));
    const expected=await catalog();
    a.equal(expected.ok,true);a.equal(expected.value.next,null);
    a.deepEqual(expected.value.records.map(x=>x.id),[series.capture.id]);
    const rows=[],executionModes=[];
    const snapshot=()=>app.evaluate(({app})=>app.getAppMetrics().map(({pid,type,creationTime})=>({pid,type,creationTime})));
    const row=async mode=>{
        if(forceGc)await forceGc();
        a.deepEqual(await catalog(),expected);
        a.deepEqual(fs.readdirSync(work).filter(x=>/^\.diagnostic-hub-export-|^(?:capture-[12]|cancelled)\.json$/.test(x)),[]);
        await expect(series.results.getByRole('button',{name:'Download QA results',exact:true})).toBeEnabled({timeout:4000});
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const info=await observeHelpers(snapshot,{main:identity.mainPid,renderer:identity.rendererPid});
        const sample=checkpointByRole(info.sampled.map(readPss));
        a.ok(sample.helpers.processes>0);
        if(rows.length)compareRoleCheckpoints(rows[0].sample,sample);
        rows.push({mode,sample});
    };
    await row('baseline');
    let digest;
    const match=next=>{
        a.match(next,/^[a-f0-9]{64}$/);
        digest??=next;
        a.equal(next,digest);
    };
    const runCycle=async(i,mode,phase,boundary)=>{
        a.equal(executionModes.length,i);
        stage(fullMode?'fd-'+(i+1)+'-s':'case-'+(i+1)+'-'+mode);
        if(mode==='normal'){
            for(const j of [1,2]){
                const file=path.join(work,'capture-'+j+'.json');
                if(firstSlot)stage('save-'+j+'-picker');
                a.ok(!fs.existsSync(file));
                await series.invoke(file);
                if(firstSlot)stage('save-'+j+'-ui-result');
                await expect(series.results.getByText('Export saved.',{exact:true})).toBeVisible({timeout:10000});
                if(firstSlot)stage('save-'+j+'-verify-bytes');
                match((await series.verify(file)).digest);
                if(firstSlot)stage('save-'+j+'-dispose');
                fs.unlinkSync(file);
            }
        }else{
            const r=await runResultsCancel({...args,stage:phase=>stage('case-'+(i+1)+'-'+phase),
                series,failureMode:mode==='enospc'?'plain':undefined});
            match(r.digest);
            a.equal(r.finalizedWithoutPartial,true);
            a.equal(r.classification,mode==='enospc'?'ENOSPC':'cancelled');
            a.equal(r.cancelWaitedForClose,mode==='cancel');
        }
        if(boundary){
            stage(fullMode?'fd-'+(i+1)+'-b':firstSlot?'boundary-wait':'case-'+(i+1)+'-boundary');
            try {await boundary();}
            catch(error){
                if(['save-clock-stalled','save-clock-late'].includes(error?.code))stage(error.code);
                throw error;
            }
            if(firstSlot)stage('boundary-reached');
        }
        stage(fullMode?'fd-'+(i+1)+'-q':'case-'+(i+1)+'-clean');
        if(firstSlot)stage('quiescent-sample');
        await row(phase??mode);
        if(firstSlot)stage('quiescent-verified');
        executionModes.push(mode);
    };
    let timing,diagnostic;
    if(fullProbe){
        a.ok(fullMode);
        diagnostic=await runFullDurationProbe({cycle:(ordinal,phase,boundary)=>runCycle(ordinal-1,'normal',phase,boundary)});
    }else if(fullMode)
        timing=await runFullDurationSaves({cycle:(ordinal,phase,boundary)=>runCycle(ordinal-1,'normal',phase,boundary)});
    else if(firstSlot)
        diagnostic=await runFirstWarmupSlot({cycle:(ordinal,phase,boundary)=>runCycle(ordinal-1,'normal',phase,boundary)});
    else if(timed)
        timing=await runTimedSaves({cycle:(ordinal,phase,boundary)=>runCycle(ordinal-1,timedMode(timed,ordinal,phase),phase,boundary)});
    else
        for(const [i,mode] of schedule.entries())await runCycle(i,mode);
    const totals=(from,to)=>{
        const groups=compareRoleCheckpoints(rows[from].sample,rows[to].sample).roles;
        const values=Object.fromEntries(roles.map(k=>[k,groups[k].pssDeltaBytes]));
        return {roles:values,pssDeltaBytes:Object.values(values).some(x=>x===null)?null:Object.values(values).reduce((a,b)=>a+b,0)};
    };
    let measured;
    if(timing){
        const {warmupCycles:w,measuredCycles:m}=timing;
        a.deepEqual(rows.map(x=>x.mode),['baseline',...Array(w).fill('warmup'),...Array(m).fill('measured')]);
        measured={warmup:totals(0,w),measured:totals(w,w+m),finalFive:totals(w+m-5,w+m),
            measuredPssByCycle:Array.from({length:m},(_,i)=>totals(w+i,w+i+1).pssDeltaBytes)};
        a.deepEqual(executionModes.slice(0,w),Array(w).fill('normal'));
        measured.modes=executionModes.slice(w);
        a.deepEqual(measured.modes,timed==='mixed'?mixedMeasured:Array(m).fill('normal'));
        measured.byMode=byMode(measured.measuredPssByCycle,measured.modes);
    }
    const deleted=await page.evaluate(id=>window.diagnosticHub.captureStorage({op:'delete',id}),series.capture.id);
    a.equal(deleted.ok,true);
    const final=await catalog();
    a.equal(final.ok,true);a.deepEqual(final.value.records,[]);a.equal(final.value.next,null);
    stage('series-retired');
    return {gc:fullMode??'normal',oneLaunch:true,ownerStable:true,equalCatalog:true,verifiedData:true,
        twoSaveAttemptsPerCycle:true,finalCatalogEmpty:true,checkpoints:rows.length,
        ...(diagnostic?{diagnostic}:timing?{timing,normalOnly:timed!=='mixed',measured}:{cycles:summarize(rows)}),
        ...(fullMode?{scope:'linux-stored-save-workload-only',rolesObserved:roles}:{}),
        reviewedLimitsApplied:false,fullMemoryQualification:false};
}
module.exports={runRepeatedResults,summarize,schedule,timedMode,byMode,mixedMeasured};
