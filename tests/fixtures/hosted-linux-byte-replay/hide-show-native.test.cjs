'use strict';
const a=require('node:assert/strict'),{test}=require('node:test');
const {runOpened}=require('./hide-show-native.cjs'),{next}=require('./rearm-capture.cjs');
const {ownedVisibility}=require('./visibility.cjs');
function fixture(bad){
 let shown=true,connected=true,started=false,held=true,finished=false,holdChecks=0;
 return {connect:async()=>{},catalog:async()=>finished?[{header:{command:next},state:'complete',committedBytes:96}]:[],
 snapshot:async()=>({main:'1',renderer:bad==='renderer'&&!shown?'3':'2',generation:connected?'live':''}),
 visibility:async()=>({windowVisible:shown,rendererState:shown||bad==='missing visibility'?'visible':'hidden'}),
 start:async()=>{started=true;},hold:async()=>{a.equal(started&&held,true);if(++holdChecks===2&&bad==='lost hold')throw Error('lost');},
 hide:async()=>{shown=false;},show:async()=>{shown=true;},
 release:async()=>{a.equal(shown,true);held=false;},finish:async()=>{a.equal(held,false);finished=true;return {completion:'exit',bytes:bad==='wrong bytes'?95:96};},
 disconnect:async()=>{if(bad!=='still connected')connected=false;}};
}
test('held capture survives owned hide and restore',async()=>{
 const x=await runOpened(fixture());a.equal(x.captureBytes,96);a.equal(x.fullMemoryQualification,false);
});
for(const k of ['renderer','missing visibility','lost hold','wrong bytes','still connected'])
 test('rejects '+k,async()=>await a.rejects(()=>runOpened(fixture(k))));
test('window adapter requires matching renderer and both visibility witnesses',async()=>{
 let shown=true,at=0,pid=500,stuck=false;
 const win={isDestroyed:()=>false,webContents:{getOSProcessId:()=>pid},isVisible:()=>shown,
  hide:()=>{shown=false;},show:()=>{shown=true;}};
 const app={evaluate:async(fn,args)=>fn({BrowserWindow:{getAllWindows:()=>[win]}},args)};
 const page={evaluate:async()=>shown||stuck?'visible':'hidden'};
 const x=ownedVisibility(app,page,{mainPid:process.pid,rendererPid:500},{pause:async ms=>{at+=ms;},now:()=>at});
 await x.hideOwnedWindow(); await x.showOwnedWindow();
 pid=600; await a.rejects(()=>x.hideOwnedWindow(),/wrong window owner count/);
 pid=500; stuck=true; await a.rejects(()=>x.hideOwnedWindow(),/did not agree/);
});
