'use strict';
const a=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {execFile}=require('node:child_process'), runFile=require('node:util').promisify(execFile);
const {performance}=require('node:perf_hooks');
const command='fixture-only', name='Owned serial export fixture';
function failureClass(error) {
    if(error?.code==='ERR_ASSERTION')return 'serial-error-assertion';
    if(error?.name==='TimeoutError')return 'serial-error-timeout';
    if(typeof error?.message==='string'&&error.message.includes('strict mode violation'))return 'serial-error-selector';
    return 'serial-error-other';
}
async function waitForOutcome(sample,options={}) {
    const now=options.now??(()=>performance.now()), sleep=options.sleep??(ms=>new Promise(r=>setTimeout(r,ms)));
    const deadline=now()+(options.deadlineMs??100000);
    while(now()<deadline){
        let timer, ready;
        if(options.now)ready=await sample(); // deterministic local fixture clock
        else try {
            ready=await Promise.race([Promise.resolve().then(sample),new Promise(resolve=>{
                timer=setTimeout(()=>resolve(false),Math.max(0,deadline-now()));
            })]);
        } finally {clearTimeout(timer);}
        const left=deadline-now();
        if(ready===true&&left>=0)return;
        if(left<=0)break;
        await sleep(Math.min(350,left));
    }
    const err=Error('Owned Serial outcome not ready within its verification deadline.');
    err.name='TimeoutError';
    throw err;
}
async function exercise(page,expect,identity,work,env,mark,fixturePath) {
    a.equal(new URL(page.url()).protocol,'app:');
    const fixture=fs.readFileSync(fixturePath,'utf8');
    a.ok(fixture.length>0&&fixture.length<16000);
    await page.addInitScript({content:`
        if(window.top===window&&location.protocol==='app:'){
            ${fixture}
            const producer=HubOwnedSerialFixture.installProductSerial();
            producer.configure({bytes:33*1024**2,chunkBytes:16384,delayMs:1,tail:'rawtail33mibmarker',prompt:'qualification# '});
            Object.defineProperty(window,'__hubOwnedSerialExportFixture',
                {value:{api:navigator.serial,port:producer.port,snapshot:producer.snapshot}});
        }
    `});
    await page.reload({timeout:15000});
    await expect(page.getByRole('heading',{name:'Device overview'})).toBeVisible({timeout:10000});
    a.equal(await page.evaluate(async()=>{
        const f=window.__hubOwnedSerialExportFixture;
        if(!f||f.api!==navigator.serial||typeof window.diagnosticHub?.captureStorage!=='function')return false;
        const ports=await navigator.serial.getPorts();
        return ports.length===1&&ports[0]===f.port&&f.snapshot().opens===0;
    }),true);
    mark('serial-fixture-ready');
    const getSerial=()=>page.getByRole('region',{name:'Local serial terminal',exact:true});
    await page.getByRole('button',{name:'Serial',exact:true}).click();
    await getSerial().getByLabel('Local serial port',{exact:true}).selectOption('0');
    await getSerial().getByRole('button',{name:'Connect',exact:true}).click();
    await expect(getSerial().getByText('Ready',{exact:true})).toBeVisible();
    a.equal(await page.evaluate(()=>window.__hubOwnedSerialExportFixture.snapshot().opens),1);
    mark('serial-connected');
    const getFlow=()=>page.getByRole('region',{name:'Automation',exact:true});
    const setup=(s)=>getFlow().getByRole('navigation',{name:'Automation setup steps'})
        .getByRole('button',{name:new RegExp(s)}).click();
    mark('serial-enter-automation');
    await page.getByRole('button',{name:'Automation',exact:true}).click();
    mark('serial-configure-connection');
    await setup('Connection');
    await getFlow().getByLabel('Automation transport',{exact:true}).selectOption('serial');
    await getFlow().getByLabel('Serial completion prompt',{exact:true}).fill('qualification# ');
    await getFlow().getByLabel('Serial automation line ending',{exact:true}).selectOption('LF');
    mark('serial-configure-commands');
    await setup('Commands');
    const remove=getFlow().getByRole('button',{name:'Remove',exact:true});
    for (let i=0;i<19&&(await remove.count())>1;i++) await remove.last().click();
    a.ok((await remove.count())<=1);
    await getFlow().getByLabel('Enabled',{exact:true}).check();
    await getFlow().getByLabel('Command 1 script',{exact:true}).fill(command);
    await getFlow().getByLabel('Step 1 name (optional)',{exact:true}).fill(name);
    mark('serial-configure-timing');
    await setup('Timing');
    await getFlow().getByLabel('Command timeout',{exact:true}).fill('90');
    await getFlow().getByLabel('Run mode',{exact:true}).selectOption('immediate');
    await getFlow().getByLabel('Command 1 delay',{exact:true}).fill('0');
    await getFlow().getByLabel('Repeat completed flow',{exact:true}).uncheck();
    mark('serial-open-review');
    await setup('Review');
    const readPage=async()=>page.evaluate(async()=>{
        const reply=await window.diagnosticHub.captureStorage({op:'page',limit:50});
        if(!reply.ok)throw Error('Owned capture catalog unavailable.');
        return reply.value.records.map(r=>({id:r.id,state:r.state,command:r.header.command,bytes:r.committedBytes}));
    });
    mark('serial-check-empty-catalog');
    a.deepEqual(await readPage(),[]);
    const start=performance.now();
    mark('serial-start-command');
    await getFlow().getByRole('button',{name:'Run once',exact:true}).click();
    mark('serial-await-outcome');
    await waitForOutcome(()=>page.evaluate(async ({command})=>{
        const r=await window.diagnosticHub.captureStorage({op:'page',limit:50});
        if(!r.ok)return false;
        const rows=r.value.records.filter(x=>x.header.command===command&&x.state==='complete');
        if(rows.length!==1)return false;
        const o=await window.diagnosticHub.captureStorage({op:'result',id:rows[0].id});
        return o.ok&&o.value?.completion==='prompt-observed'&&o.value.exitCode===null;
    },{command}));
    mark('serial-read-complete-catalog');
    const rows=await readPage();
    mark('serial-check-result-count'); a.equal(rows.length,1);
    const [{id,state,bytes,command:seen}]=rows;
    mark('serial-check-result-id'); a.match(id,/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    mark('serial-check-result-state'); a.equal(state,'complete'); a.equal(seen,command);
    mark('serial-check-result-size'); a.equal(bytes,34603025);
    const captured=performance.now();
    mark('serial-snapshot-producer');
    const s=await page.evaluate(()=>window.__hubOwnedSerialExportFixture.snapshot());
    mark('serial-check-produced'); a.equal(s.produced,bytes);
    mark('serial-check-send-count'); a.equal(s.writes,1);
    mark('serial-check-drained'); a.equal(s.remaining,0);a.equal(s.pumping,false);a.equal(s.promptPending,false);
    const producerTiming=s.producerTiming;
    verifyProducerTiming(producerTiming,captured-start);
    const attributionArm=process.env.HUB_SERIAL_ATTRIBUTION_ARM;
    a.ok(attributionArm==='base'||attributionArm==='new','unknown attribution arm');
    let attribution=null;
    mark('serial-validate-attribution');
    if(attributionArm==='new') attribution=require('./attribute-receipt.cjs')(s);
    else {
        a.equal(s.intervalEvidence?.timingOverflow,false);
        a.equal(s.intervalEvidence.producerGaps.length,2112);
        a.equal(s.intervalEvidence.receiveTimings.length,0);
    }
    mark('serial-capture-sealed');
    mark('serial-find-result');
    const results=getFlow().locator('[aria-label="Stored Serial captures"]');
    await expect(results.getByText(name,{exact:true})).toBeVisible({timeout:10000});
    const out=path.join(work,'capture-family.json');
    a.ok(!fs.existsSync(out));
    mark('serial-open-save');
    await results.getByLabel('Export format',{exact:true}).selectOption('json',{timeout:4000});
    const saveRequested=performance.now();
    await results.getByRole('button',{name:'Download QA results',exact:true}).click({timeout:4000});
    await runFile('/usr/bin/python3',['-IB',path.join(__dirname,'display-guard.py'),'--check-only'],
        {encoding:'utf8',maxBuffer:8192,timeout:7000,env});
    await runFile('/usr/bin/python3',['-IB',path.join(__dirname,'save-dialog-family.py'),
        String(identity.mainPid),out,'save'],{encoding:'utf8',maxBuffer:8192,timeout:12000,env:{
        ...env,HUB_TEST_WORK:path.dirname(work),HUB_ROUNDTRIP_ROOT:path.dirname(work)}});
    const dialogHelperReturned=performance.now();
    await expect(results.getByText('Export saved.',{exact:true})).toBeVisible({timeout:30000});
    const saved=performance.now();
    a.ok(!fs.readdirSync(work).some(p=>p.startsWith('.diagnostic-hub-export-')));
    const verification=await runFile(process.execPath,[path.join(__dirname,'verify-serial.cjs'),work,out,id],
        {encoding:'utf8',maxBuffer:2048,timeout:15000,env});
    const receipt=JSON.parse(verification.stdout);
    a.equal(receipt.observed,bytes);a.equal(receipt.rawSha256,'5857c9540200d2f8795974d5a36395a1e3a5163e5029128baab19411133086d9');
    const witnessed=performance.now();
    mark('serial-export-witnessed');
    await page.getByRole('button',{name:'Serial',exact:true}).click();
    await getSerial().getByRole('button',{name:'Disconnect',exact:true}).click();
    await page.waitForFunction(()=>{
        const s=window.__hubOwnedSerialExportFixture.snapshot();
        return s.opens===1&&s.closes===1&&!s.readerActive&&!s.writerActive&&!s.pumping&&!s.promptPending&&!s.heldOpen&&!s.heldWrite&&s.remaining===0;
    },undefined,{timeout:15000});
    mark('serial-fixture-closed');
    const retired=performance.now();
    const savePhasesMs={
        beforeRequest:Math.round(saveRequested-captured),
        requestThroughDialogHelper:Math.round(dialogHelperReturned-saveRequested),
        dialogHelperThroughSavedObservation:Math.round(saved-dialogHelperReturned),
        savedThroughIndependentWitness:Math.round(witnessed-saved),
        witnessThroughFixtureRetirement:Math.round(retired-witnessed),
    };
    return {...receipt,id,producerTiming,savePhasesMs,attributionArm,attribution,captureMs:Math.round(captured-start),saveMs:Math.round(saved-captured),
        retainedAndVerifiedMs:Math.round(retired-start),serialFixtureClosed:true,
        physicalSerialQualified:false,fullMemoryQualification:false,releaseAcceptance:false};
}
async function run(page,expect,identity,work,env,mark,fixturePath){
    try{return await exercise(page,expect,identity,work,env,mark,fixturePath);}
    catch(error){mark(failureClass(error));throw error;}
}
function verifyProducerTiming(t,captureMs){
    a.equal(t?.chunks,2113);
    for(const k of ['spanMs','delayMs','enqueueMs','betweenPumpsMs'])
        a.ok(Number.isFinite(t[k])&&t[k]>=0&&t[k]<=captureMs+10,k);
    a.ok(Math.abs(t.spanMs-t.delayMs-t.enqueueMs-t.betweenPumpsMs)<1);
}
module.exports={run,failureClass,waitForOutcome,verifyProducerTiming};
