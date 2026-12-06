'use strict';
const a=require('node:assert/strict'),{test}=require('node:test');
const {runOpened}=require('./hide-show-native.cjs'),{next}=require('./rearm-capture.cjs');
const {ownedVisibility,xidFromHandle,xMapState}=require('./visibility.cjs');
function fixture(bad){
 let shown=true,connected=false,started=false,held=true,finished=false,holdChecks=0;
 return {connect:async()=>{connected=true;},catalog:async()=>finished?[{header:{command:next},state:'complete',committedBytes:96}]:[],
 snapshot:async()=>({main:'1',renderer:bad==='renderer'&&!shown?'3':'2',generation:connected?'live':''}),
 native:async v=>a.equal(shown,v),policy:async active=>a.equal((started&&!finished)||(finished&&bad==='lease retained'),active),
 dom:async()=>bad==='invalid DOM'?'unknown':shown?'visible':(started||bad==='idle DOM stays visible')?'visible':'hidden',
 start:async()=>{started=true;},hold:async()=>{a.equal(started&&held,true);if(++holdChecks===2&&bad==='lost hold')throw Error('lost');},
 hide:async()=>{if(started&&bad==='native not hidden')throw Error('native');shown=false;},show:async()=>{shown=true;},
 release:async()=>{a.equal(shown,true);held=false;},finish:async()=>{a.equal(held,false);finished=true;return {completion:'exit',bytes:bad==='wrong bytes'?95:96};},
 disconnect:async()=>{if(bad!=='still connected')connected=false;}};
}
test('idle and active native hide, exact capture and policy restore',async()=>{
 const x=await runOpened(fixture());
 a.equal(x.captureBytes,96);a.equal(x.idleVisibilityControl,true);a.equal(x.leaseRestored,true);
 a.equal(x.fullMemoryQualification,false);
 a.deepEqual(x.domStates,['hidden','visible','visible','visible']);
});
test('idle DOM remaining visible is reported, not used as X map evidence',async()=>{
 const x=await runOpened(fixture('idle DOM stays visible'));a.equal(x.domStates[0],'visible');
});
for(const k of ['renderer','invalid DOM','lost hold','wrong bytes','still connected','native not hidden','lease retained'])
 test('rejects '+k,async()=>await a.rejects(()=>runOpened(fixture(k))));
test('X11 witness is bounded and binds exact window id',()=>{
 a.equal(xidFromHandle('0200400000000000'),'0x400002');
 a.equal(xidFromHandle('02004000'),'0x400002');
 for(const h of ['0','00000000','0200400001000000'])a.throws(()=>xidFromHandle(h));
 const row=(x,state)=>'\nxwininfo: Window id: '+x+' "test"\n  Map State: '+state+'\n';
 a.equal(xMapState(row('0x400002','IsViewable'),'0x400002'),'IsViewable');
 a.equal(xMapState(row('0x00400002','IsUnMapped'),'0x400002'),'IsUnMapped');
 a.throws(()=>xMapState(row('0x400003','IsUnMapped'),'0x400002'));
 a.throws(()=>xMapState(row('0x400002','IsUnMapped')+'  Map State: IsViewable\n','0x400002'));
});
test('window adapter requires same native handle and actual X11 map transition',async()=>{
 let shown=true,at=0,pid=500,throttling=true,stuck=false,changed=false;
 const win={isDestroyed:()=>false,webContents:{getOSProcessId:()=>pid,getBackgroundThrottling:()=>throttling},isVisible:()=>shown,
  getNativeWindowHandle:()=>Buffer.from(changed?'03004000':'02004000','hex'),hide:()=>{shown=false;},show:()=>{shown=true;}};
 const app={evaluate:async(fn,args)=>fn({BrowserWindow:{getAllWindows:()=>[win]}},args)};
 const page={evaluate:async()=>shown||!throttling?'visible':'hidden'};
 const x=ownedVisibility(app,page,{mainPid:process.pid,rendererPid:500},{pause:async ms=>{at+=ms;},now:()=>at,
  mapState:id=>{a.equal(id,'0x400002');return shown||stuck?'IsViewable':'IsUnMapped';}});
 await x.hideOwnedWindow();await x.policy(false);a.equal(await x.dom(),'hidden');
 await x.showOwnedWindow();throttling=false;await x.hideOwnedWindow();await x.policy(true);a.equal(await x.dom(),'visible');
 await x.showOwnedWindow();stuck=true;
 await a.rejects(()=>x.hideOwnedWindow(),/independent X11/);
 changed=true;await a.rejects(()=>x.showOwnedWindow(),/identity changed/);
 pid=600;await a.rejects(()=>x.hideOwnedWindow(),/wrong window owner count/);
});
