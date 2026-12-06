'use strict';
const a=require('node:assert/strict'),{test}=require('node:test');
const {runOpened}=require('./hide-show-native.cjs'),{next}=require('./rearm-capture.cjs');
const {ownedVisibility,witnessMatches}=require('./visibility.cjs');
function fixture(bad){
 let shown=true,connected=false,started=false,held=true,finished=false,holdChecks=0;
 return {connect:async()=>{connected=true;},catalog:async()=>finished?[{header:{command:next},state:'complete',committedBytes:96}]:[],
 snapshot:async()=>({main:'1',renderer:bad==='renderer'&&!shown?'3':'2',generation:connected?'live':''}),
 witness:async(expected,active)=>{
    const live=(started&&!finished)||(finished&&bad==='lease retained');
    const rendererState=(shown||live||(bad==='missing idle visibility'&&!started))?'visible':'hidden';
    a.equal(witnessMatches({windowVisible:shown,backgroundThrottling:!live,rendererState},{shown:expected,active}),true);
 },
 start:async()=>{started=true;},hold:async()=>{a.equal(started&&held,true);if(++holdChecks===2&&bad==='lost hold')throw Error('lost');},
 hide:async()=>{if(!started||bad!=='native not hidden')shown=false;},show:async()=>{shown=true;},
 release:async()=>{a.equal(shown,true);held=false;},finish:async()=>{a.equal(held,false);finished=true;return {completion:'exit',bytes:bad==='wrong bytes'?95:96};},
 disconnect:async()=>{if(bad!=='still connected')connected=false;}};
}
test('idle hide, live native hide with visible renderer, restore, and lease retire',async()=>{
 const x=await runOpened(fixture());
 a.equal(x.captureBytes,96);a.equal(x.idleVisibilityControl,true);a.equal(x.leaseRestored,true);
 a.equal(x.fullMemoryQualification,false);
});
for(const k of ['renderer','missing idle visibility','lost hold','wrong bytes','still connected','native not hidden','lease retained'])
 test('rejects '+k,async()=>await a.rejects(()=>runOpened(fixture(k))));
test('window adapter uses separate native and renderer witnesses in both policy states',async()=>{
 let shown=true,at=0,pid=500,throttling=true,stuck=false;
 const win={isDestroyed:()=>false,webContents:{getOSProcessId:()=>pid,getBackgroundThrottling:()=>throttling},isVisible:()=>shown,
  hide:()=>{if(!stuck)shown=false;},show:()=>{shown=true;}};
 const app={evaluate:async(fn,args)=>fn({BrowserWindow:{getAllWindows:()=>[win]}},args)};
 const page={evaluate:async()=>shown||!throttling?'visible':'hidden'};
 const x=ownedVisibility(app,page,{mainPid:process.pid,rendererPid:500},{pause:async ms=>{at+=ms;},now:()=>at});
 await x.hideOwnedWindow();await x.witness(false,false);
 await x.showOwnedWindow();await x.witness(true,false);
 throttling=false;await x.hideOwnedWindow();await x.witness(false,true);
 await a.rejects(()=>x.witness(false,false),/did not match/);
 await x.showOwnedWindow();stuck=true;
 await a.rejects(()=>x.hideOwnedWindow(),/native window visibility/);
 pid=600;await a.rejects(()=>x.hideOwnedWindow(),/wrong window owner count/);
});
