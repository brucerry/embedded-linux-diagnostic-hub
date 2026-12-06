'use strict';
const a=require('node:assert/strict');
function ownedVisibility(app,page,{mainPid,rendererPid},{pause=(ms)=>new Promise(r=>setTimeout(r,ms)),now=()=>performance.now()}={}){
    a.ok(Number.isSafeInteger(mainPid)&&mainPid>1&&Number.isSafeInteger(rendererPid)&&rendererPid>1&&mainPid!==rendererPid);
    const operate=action=>app.evaluate(({BrowserWindow},x)=>{
        if(process.pid!==x.mainPid)throw Error('wrong main process');
        const matches=BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed()&&w.webContents.getOSProcessId()===x.rendererPid);
        if(matches.length!==1)throw Error('wrong window owner count');
        const win=matches[0];
        if(x.action==='hide')win.hide();
        else if(x.action==='show')win.show();
        return win.isVisible();
    },{action,mainPid,rendererPid});
    const visibility=async()=>({windowVisible:await operate('sample'),
        rendererState:await page.evaluate(()=>document.visibilityState)});
    const change=async shown=>{
        await operate(shown?'show':'hide');
        const deadline=now()+5000;
        do{
            const v=await visibility();
            if(v.windowVisible===shown&&v.rendererState===(shown?'visible':'hidden'))return;
            await pause(25);
        }while(now()<deadline);
        throw Error('window and exact renderer visibility did not agree');
    };
    return {visibility,hideOwnedWindow:()=>change(false),showOwnedWindow:()=>change(true)};
}
module.exports={ownedVisibility};
