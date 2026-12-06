'use strict';
const a=require('node:assert/strict');
const {next,readProductionCapture}=require('./rearm-capture.cjs');
const {waitCaptureReady}=require('./wait-capture-ready.cjs');
const {connect,startFixedCommand}=require('./rearm-ui.cjs');
const {procSample}=require('./memory-pilot.cjs');
function makeSession({app,page,expect,identity,peer,visibility,stage}){
    const {mainPid,rendererPid}=identity;
    async function snapshot(){
        const pids=await app.evaluate(({BrowserWindow})=>[process.pid,BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId()]);
        a.deepEqual(pids,[mainPid,rendererPid]);
        const generation=await page.evaluate(()=>window.diagnosticHub.automationConnection());
        return {main:procSample(mainPid).start,renderer:procSample(rendererPid).start,generation};
    }
    const catalog=()=>page.evaluate(async()=>{
        const r=await window.diagnosticHub.captureStorage({op:'page',limit:10});
        if(!r.ok||r.value.next!==null)throw Error('catalog not complete');
        return r.value.records;
    });
    return {
        connect:()=>connect(page,expect,peer,false,stage),snapshot,catalog,
        start:()=>startFixedCommand(page,expect,next,stage),
        hold:()=>peer.assertVisibilityHold(),
        hide:()=>visibility.hideOwnedWindow(),show:()=>visibility.showOwnedWindow(),
        visibility:()=>visibility.visibility(),
        release:()=>peer.releaseVisibilityHold(),
        async finish(){
            await waitCaptureReady(page,next);
            a.equal(await peer.verifyPersistent(1,false,true),true);
            return readProductionCapture(page,next);
        },
        async disconnect(){
            await page.getByRole('button',{name:'Overview',exact:true}).click({timeout:10000});
            await page.locator('.connection-button[data-connection="connected"]').click({timeout:10000});
            await page.waitForFunction(()=>window.diagnosticHub.automationConnection()==='',undefined,{timeout:10000});
            a.equal(await peer.verifyPersistent(1,true,true),true);
        }
    };
}
async function runOpened(io,mark=()=>{}){
    const vis=shown=>({windowVisible:shown,rendererState:shown?'visible':'hidden'});
    mark('hide-connect');
    await io.connect();
    const expected=await io.snapshot();
    a.ok(typeof expected.generation==='string'&&expected.generation.length>0&&expected.generation.length<=128);
    const unchanged=async()=>a.deepEqual(await io.snapshot(),expected);
    a.deepEqual(await io.visibility(),vis(true));
    a.deepEqual(await io.catalog(),[]);
    mark('hide-enter-live');
    await io.start();await io.hold();await unchanged();
    mark('hide-window');
    await io.hide();a.deepEqual(await io.visibility(),vis(false));await unchanged();await io.hold();
    mark('hide-restore');
    await io.show();a.deepEqual(await io.visibility(),vis(true));await unchanged();await io.hold();
    mark('hide-release');
    await io.release();
    mark('hide-completion');
    a.deepEqual(await io.finish(),{completion:'exit',bytes:96});
    const rows=await io.catalog();
    a.equal(rows.length,1);a.equal(rows[0].header.command,next);
    a.equal(rows[0].state,'complete');a.equal(rows[0].committedBytes,96);
    await unchanged();
    mark('hide-disconnect');await io.disconnect();
    a.deepEqual(await io.snapshot(),{...expected,generation:''});
    return {sameGeneration:true,sameRenderer:true,hiddenAndRestored:true,sealed:true,captureBytes:96,
        peerRetired:true,fullMemoryQualification:false};
}
module.exports={makeSession,runOpened};
