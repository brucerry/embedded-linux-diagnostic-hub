'use strict';
const a=require('node:assert/strict');
const {setTimeout:sleep}=require('node:timers/promises');
const {old,next,readProductionCapture}=require('./rearm-capture.cjs');
const {observeProductionPreload}=require('./preload-lifetime.cjs');
const T=10000;
function connected(page){return page.locator('.connection-button[data-connection="connected"]');}
async function connect(page,expect,peer,known,mark=()=>{}){
    const progress=label=>{if(known)mark('reconnect-'+label);};
    const {host,port,fingerprint}=peer.descriptor;
    a.equal(host,'127.0.0.1');
    a.ok(Number.isInteger(port)&&port>1024&&port<=65535);
    a.match(fingerprint,/^SHA256:[A-Za-z0-9+/]{43}$/);
    await page.getByRole('button',{name:'Overview',exact:true}).click({timeout:T});progress('overview');
    await expect(connected(page)).toHaveCount(0,{timeout:T});progress('cleared-badge');
    await page.getByRole('button',{name:'Connect device',exact:true}).click({timeout:T});
    const dlg=page.getByRole('dialog',{name:'Connect a Linux device',exact:true});
    const verify=dlg.getByRole('alertdialog');
    await expect(dlg).toBeVisible({timeout:T});progress('dialog');
    await expect(dlg.getByLabel('Gateway HTTPS address',{exact:true})).toHaveCount(0);
    const fill=(name,value)=>dlg.getByLabel(name,{exact:true}).fill(value,{timeout:T});
    await fill('Hostname or IP address',host);await fill('Port',String(port));await fill('SSH username','engineer');
    await dlg.getByLabel('Authentication',{exact:true}).selectOption('password',{timeout:T});
    await fill('Password','device-test-password');
    await dlg.getByRole('button',{name:'Connect via SSH',exact:true}).click({timeout:T});progress('submit');
    let approved=false;
    const deadline=Date.now()+45000;
    while(await dlg.isVisible()){
        if(await verify.isVisible()){
            a.equal(approved,false);
            await expect(verify.locator('.host-fingerprint').last().locator('code')).toHaveText(fingerprint,{timeout:T});
            await expect(verify.locator('strong')).toHaveText(host+':'+port,{timeout:T});
            await verify.getByRole('button',{name:'Trust device',exact:true}).click({timeout:T});
            approved=true;
            await expect(verify).not.toBeVisible({timeout:T});
        }
        if(await dlg.locator('.form-error').isVisible())throw Error('Owned fixture connection rejected');
        a.ok(Date.now()<deadline,'Owned loopback SSH modal timed out');
        await sleep(30);
    }
    a.ok(approved||known,'Fresh profile did not show expected host identity');
    await expect(connected(page)).toBeEnabled({timeout:T});progress('authenticated');
    const live=page.getByRole('switch',{name:'Live updates',exact:true});
    if(await live.getAttribute('aria-checked')==='true')await live.click({timeout:T});
    await expect(live).toHaveAttribute('aria-checked','false',{timeout:T});
}
function flow(page){return page.getByRole('region',{name:'Automation',exact:true});}
async function setup(page,section){
    await flow(page).getByRole('navigation',{name:'Automation setup steps'}).getByRole('button',{name:new RegExp(section)}).click({timeout:T});
}
async function startFixedCommand(page,expect,command,mark=()=>{}){
    const lane=command===old?'old-':'new-';
    a.ok(command===old||command===next);
    await page.getByRole('button',{name:'Automation',exact:true}).click({timeout:T});
    mark(lane+'automation-open');
    await setup(page,'Connection');
    const label=name=>flow(page).getByLabel(name,{exact:true});
    await label('Automation transport').selectOption('ssh',{timeout:T});
    await label('SSH execution mode').selectOption('independent-script',{timeout:T});
    mark(lane+'transport-selected');
    await setup(page,'Commands');
    const removes=flow(page).getByRole('button',{name:'Remove',exact:true});
    for(let i=0;i<8&&await removes.count()>1;i++)await removes.last().click({timeout:T});
    a.ok(await removes.count()<=1);
    await label('Enabled').check({timeout:T});
    await label('Command 1 script').fill(command,{timeout:T});
    mark(lane+'command-entered');
    await setup(page,'Timing');
    await label('Command timeout').fill('60',{timeout:T});
    await label('Command 1 delay').fill('0',{timeout:T});
    await label('Run mode').selectOption('immediate',{timeout:T});
    await label('Repeat completed flow').uncheck({timeout:T});
    await label('Capture device time').uncheck({timeout:T});
    mark(lane+'timing-set');
    await setup(page,'Review');
    const run=flow(page).getByRole('button',{name:'Run once',exact:true});
    await expect(run).toBeEnabled({timeout:T});await run.click({timeout:T});mark(lane+'run-clicked');
}
async function awaitCapture(page,command){
    await page.waitForFunction(async command=>{
        const api=window.diagnosticHub.captureStorage;
        const r=await api({op:'page',limit:10});
        if(!r.ok)throw Error('Native catalog refused');
        const rows=r.value.records.filter(x=>x.header.command===command);
        if(rows.length>1)throw Error('Duplicate command capture');
        if(rows.length===0||rows[0].state==='active')return false;
        const outcome=await api({op:'result',id:rows[0].id});
        if(!outcome.ok)throw Error('Native result refused');
        return Boolean(outcome.value);
    },command,{timeout:15000,polling:100});
    return readProductionCapture(page,command);
}
async function attemptRearm({app,page,expect,peer,procSample,identity,checkpoint,mark=()=>{},diagnose=()=>{}}){
    const witness=observeProductionPreload(app,page,procSample,{
        main:{pid:identity.mainPid,start:procSample(identity.mainPid).start},
        renderer:{pid:identity.rendererPid,start:procSample(identity.rendererPid).start}
    });
    let stage='clean-start';
    try{
        await checkpoint(stage);
        stage='connect';await connect(page,expect,peer,false);await witness.record('connected');await checkpoint(stage);
        stage='interrupt';await startFixedCommand(page,expect,old,mark);await peer.dropStalledCommand();mark('peer-loss-observed');
        await page.waitForFunction(()=>window.diagnosticHub.automationConnection()==='',undefined,{timeout:T});
        await witness.record('server-loss');mark('preload-disarmed');
        let oldCapture;
        try {oldCapture=await awaitCapture(page,old);}
        catch(error){
            const {readAfterLoss}=require('./classify-old-capture.cjs');
            const probe=await Promise.race([
                readAfterLoss(page,old).catch(()=> 'capture-probe-invalid'),
                sleep(2000).then(()=> 'capture-probe-invalid')
            ]);
            diagnose(probe);
            throw error;
        }
        await checkpoint(stage);
        stage='reconnect';await connect(page,expect,peer,true,mark);await witness.record('reconnected');mark('reconnect-lifetime');await checkpoint(stage);
        stage='recover';await startFixedCommand(page,expect,next,mark);
        let newCapture;
        try {newCapture=await awaitCapture(page,next);}
        catch(error) {
            const peerPhase=peer.failurePhase();
            const {diagnoseNew}=require('./classify-new-capture.cjs');
            const read=await Promise.race([
                diagnoseNew(page,next).catch(()=> 'new-probe-invalid'),
                sleep(2000).then(()=> 'new-probe-invalid')
            ]);
            diagnose(read,peerPhase);
            throw error;
        }
        mark('new-capture-verified');await checkpoint(stage);
        stage='disconnect';await page.getByRole('button',{name:'Overview',exact:true}).click({timeout:T});
        await connected(page).click({timeout:T});
        await page.waitForFunction(()=>window.diagnosticHub.automationConnection()==='',undefined,{timeout:T});
        await witness.record('disconnected');await checkpoint(stage);
        return {lifecycle:witness.finish(),peer:await peer.evidence(),oldCapture,newCapture};
    }catch(e){throw Error('Native SSH reconnect refused at '+stage,{cause:e});}
    finally{witness.dispose();}
}
module.exports={attemptRearm,connect,startFixedCommand,awaitCapture};
