import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
function replaceOnce(text,needle,replacement){
 assert.equal(text.split(needle).length,2,'Hosted fixture boundary changed');
 return text.replace(needle,replacement);
}
export function composeFocusedRunner(source,pin){
 assert.match(pin,/^[a-f0-9]{64}$/);
 assert.equal(createHash('sha256').update(source).digest('hex'),pin,'Wrong hosted fixture bytes');
 let s=source.replace("import {exerciseRejectedNativeDestination} from './packaged-save-recovery.mjs';","import {exerciseNativeSave} from './native-save/save-flow.mjs';\nimport {prepareSaveUi} from './native-save/playwright-save-ui.mjs';\nimport {verifyNativeJsonReport} from './report-witness.mjs';");
 s=replaceOnce(s,"const [root, deps, executable]=process.argv.slice(2);","const [root, deps, executable, instrumentedRoot]=process.argv.slice(2);\nassert.ok(path.isAbsolute(instrumentedRoot));");
 s=replaceOnce(s,"args:['--user-data-dir='+root+'/profile']","args:[instrumentedRoot,'--user-data-dir='+root+'/profile']");
 const from=s.indexOf(" const inner=await app.evaluate(()=>process.execPath);");
 const until=s.indexOf(" report('visible-fuse-window');",from);
 assert(from>0&&until>from&&/Require a real FUSE launch/.test(s.slice(from,until)));
 s=s.slice(0,from)+" const read=()=>app.evaluate(()=>globalThis.__hubTestReadNativeSaveState());\n const initialSaveState=await read();\n assert.equal(initialSaveState.ingressStatus,'idle');\n report('visible-instrumented-window');"+s.slice(until+" report('visible-fuse-window');".length);
 const a=s.indexOf("   report('packaged-save-cancel',");
 const b=s.indexOf("\n\n   await retained",a);
 assert(a>0&&b>a&&s.slice(a,b).includes("packaged-save-recovery"));
 s=s.slice(0,a)+`   const ui=await prepareSaveUi(capturesView,expect);
   const wait=ui.waitHeld;
   ui.waitHeld=async(port)=>{
     await wait(port);
     const state=await read();
     assert.equal(state.ingressStatus,'active');
     assert.equal(state.ownedStatus,'active');
     assert.equal(state.joined,false);
   };
   const retry=await exerciseNativeSave({
     host:{application:app,snapshot:async()=>{
       const state=await read();
       assert.ok(state.joined || state.exportOwners>0, 'No owned Save state');
       return {capture:{owners:{export:state.exportOwners}}};
     }},
     outputRoot:root,ui,verifyRetry:bytes=>verifyNativeJsonReport(bytes,{id:hit.id,...raw}).verifiedPayloadBytes===raw.bytes
   });
   report('instrumented-save-witness',retry);`+s.slice(b);
 assert(!s.includes('visible-fuse-window') && !s.includes('APPIMAGE_EXTRACT_AND_RUN ='));
 s=replaceOnce(s,"import { appendFile } from 'node:fs/promises';","import { appendFile } from 'node:fs/promises';\nimport {randomBytes} from 'node:crypto';\nimport {readOwnedOutput} from './native-save/snapshot.mjs';");
 s=replaceOnce(s,'let app, primary;', "const nonce=randomBytes(16).toString('hex');\nlet app, primary;");
 s=replaceOnce(s,"TMPDIR:'/tmp'}","TMPDIR:'/tmp',HUB_DIAGNOSTIC_SAVE_NONCE:nonce}");
 s=replaceOnce(s,"assert.equal(proc.exitCode,0);report('app-exited',{code:proc.exitCode});",
 `assert.equal(proc.exitCode,0);
 if(!primary){
   const raw=await readOwnedOutput(path.join(root,'profile'),'native-save-quit-'+nonce+'.json',4096);
   const quit=JSON.parse(raw.toString('utf8'));
   assert.deepEqual(quit,{nonce,pid:proc.pid,candidate:'1eacd58f9ac005b3ea4e6979acaca70b5dba3cda',receipt:{source:'native-will-quit',sawActive:true,hostObserved:true,joined:true,exportOwners:0,memoryQualified:false}});
   report('native-save-quit-receipt',{verified:true});
 }
 report('app-exited',{code:proc.exitCode});`);
 return s;
}
