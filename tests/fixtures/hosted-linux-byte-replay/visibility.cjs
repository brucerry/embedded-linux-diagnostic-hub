'use strict';
const a=require('node:assert/strict');
function witnessMatches(v,{shown,active}){
    return v.windowVisible===shown&&v.backgroundThrottling===!active&&
        v.rendererState===(shown||active?'visible':'hidden');
}
function ownedVisibility(app,page,{mainPid,rendererPid},{pause=(ms)=>new Promise(r=>setTimeout(r,ms)),now=()=>performance.now()}={}){
    a.ok(Number.isSafeInteger(mainPid)&&mainPid>1&&Number.isSafeInteger(rendererPid)&&rendererPid>1&&mainPid!==rendererPid);
    const operate=action=>app.evaluate(({BrowserWindow},x)=>{
        if(process.pid!==x.mainPid)throw Error('wrong main process');
        const matches=BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed()&&w.webContents.getOSProcessId()===x.rendererPid);
        if(matches.length!==1)throw Error('wrong window owner count');
        const win=matches[0];
        if(x.action==='hide')win.hide();
        else if(x.action==='show')win.show();
        return {windowVisible:win.isVisible(),backgroundThrottling:win.webContents.getBackgroundThrottling()};
    },{action,mainPid,rendererPid});
    const wait=async(read,expect,msg)=>{
        const deadline=now()+5000;
        do{
            if(expect(await read()))return;
            await pause(25);
        }while(now()<deadline);
        throw Error(msg);
    };
    const visibility=async()=>({...await operate('sample'),rendererState:await page.evaluate(()=>document.visibilityState)});
    const change=async shown=>{
        await operate(shown?'show':'hide');
        await wait(()=>operate('sample'),v=>v.windowVisible===shown,'native window visibility did not change');
    };
    const witness=(shown,active)=>wait(visibility,v=>witnessMatches(v,{shown,active}),
        'observed renderer and background policy did not match expected phase');
    return {visibility,witness,hideOwnedWindow:()=>change(false),showOwnedWindow:()=>change(true)};
}
module.exports={ownedVisibility,witnessMatches};
