'use strict';
const a=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
function xidFromHandle(hex){
    a.match(hex,/^(?:[0-9a-f]{8}|[0-9a-f]{16})$/);
    const handle=Buffer.from(hex,'hex');
    const n=handle.length===4?BigInt(handle.readUInt32LE()):handle.readBigUInt64LE();
    a.ok(n>0n&&n<=0xffffffffn,'invalid X11 window identifier');
    return '0x'+n.toString(16);
}
function xMapState(output,xid){
    a.match(xid,/^0x[0-9a-f]{1,8}$/);
    a.ok(typeof output==='string'&&output.length<=16384);
    const actual=[...output.matchAll(/^xwininfo: Window id: (0x[0-9a-fA-F]+)(?:\s|$)/gm)];
    const maps=[...output.matchAll(/^\s+Map State: (IsViewable|IsUnMapped|IsUnviewable)\s*$/gm)];
    a.equal(actual.length,1);a.equal(BigInt(actual[0][1]),BigInt(xid));a.equal(maps.length,1);
    return maps[0][1];
}
function readXMap(xid){
    const {DISPLAY,XAUTHORITY}=process.env;
    a.match(DISPLAY??'',/^:[0-9]+(?:\.[0-9]+)?$/);
    a.ok(typeof XAUTHORITY==='string'&&XAUTHORITY.startsWith('/'));
    const output=execFileSync('/usr/bin/xwininfo',['-id',xid],
      {timeout:1500,maxBuffer:16384,encoding:'utf8',env:{DISPLAY,XAUTHORITY,LC_ALL:'C'}});
    return xMapState(output,xid);
}
function ownedVisibility(app,page,{mainPid,rendererPid},{pause=(ms)=>new Promise(r=>setTimeout(r,ms)),now=()=>performance.now(),
    mapState=readXMap}={}){
    a.ok(Number.isSafeInteger(mainPid)&&mainPid>1&&Number.isSafeInteger(rendererPid)&&rendererPid>1&&mainPid!==rendererPid);
    let pinned;
    const operate=async action=>{
        const v=await app.evaluate(({BrowserWindow},x)=>{
            if(process.pid!==x.mainPid)throw Error('wrong main process');
            const matches=BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed()&&w.webContents.getOSProcessId()===x.rendererPid);
            if(matches.length!==1)throw Error('wrong window owner count');
            const win=matches[0];
            if(x.action==='hide')win.hide();
            else if(x.action==='show')win.show();
            if(x.action==='policy')return {policy:win.webContents.getBackgroundThrottling()};
            return {windowVisible:win.isVisible(),handle:win.getNativeWindowHandle().toString('hex')};
        },{action,mainPid,rendererPid});
        if(action==='policy'){a.equal(typeof v.policy,'boolean');return v.policy;}
        const xid=xidFromHandle(v.handle);
        pinned??=xid;a.equal(xid,pinned,'native window identity changed');
        return {...v,xid};
    };
    const wait=async(read,expect,msg)=>{
        const deadline=now()+5000;
        do {if(expect(await read()))return;await pause(25);}while(now()<deadline);
        throw Error(msg);
    };
    const native=shown=>wait(async()=>{
        const v=await operate('sample');return {v:v.windowVisible,map:mapState(v.xid)};
    },v=>v.v===shown&&v.map===(shown?'IsViewable':'IsUnMapped'),'window and independent X11 map state did not agree');
    const change=async shown=>{await operate(shown?'show':'hide');await native(shown);};
    return {native,policy:active=>wait(()=>operate('policy'),v=>v===!active,'background policy did not match phase'),
        dom:async()=>{
            const v=await page.evaluate(()=>document.visibilityState);
            a.ok(['visible','hidden'].includes(v),'unexpected renderer visibility label');
            return v;
        },
        hideOwnedWindow:()=>change(false),showOwnedWindow:()=>change(true)};
}
module.exports={ownedVisibility,xidFromHandle,xMapState};
