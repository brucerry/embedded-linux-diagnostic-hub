// Dormant scoped observer; no call-site registration. Adapted from the already reviewed
// native identity fixture transport, preserving direct child close and exact file pin.
import path from 'node:path';
import { app } from 'electron';
import { fixtureArgs, parseTokenAdmissionFixtureResult } from '../tests/native/windows-registry-fixture/registry-protocol.mjs';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { physicalFS } from './physical-fs';
import { assertPlainAncestors } from './setup-paths';
const file = 'windows-setup-registry.exe';
const bound=15_000;
declare const HUB_DIAGNOSTIC_REGISTRY_PROOF: boolean | undefined;
declare const HUB_DIAGNOSTIC_REGISTRY_SHA: string | undefined;
declare const HUB_DIAGNOSTIC_SETUP_RUN: string | undefined;
let invoked=false;
const nativeReasons={'self-info':'native-self-info','self-module':'native-self-module','self-mapped':'native-self-mapped','self-final':'native-self-final','self-name':'native-self-name','self-size':'native-self-size','ou-size-api':'native-ou-size-api','pu-size-api':'native-pu-size-api','ou-size-len':'native-ou-size-len','pu-size-len':'native-pu-size-len','ou-read-api':'native-ou-read-api','pu-read-api':'native-pu-read-api','ou-read-len':'native-ou-read-len','pu-read-len':'native-pu-read-len','oe-size-api-f0':'native-oe-size-api-f0','oe-size-api-f1':'native-oe-size-api-f1','oe-size-api-fe':'native-oe-size-api-fe','oe-size-api-fl':'native-oe-size-api-fl','oe-size-len-f0':'native-oe-size-len-f0','oe-size-len-f1':'native-oe-size-len-f1','oe-size-len-fe':'native-oe-size-len-fe','oe-size-len-fl':'native-oe-size-len-fl','pe-size-api-f0':'native-pe-size-api-f0','pe-size-api-f1':'native-pe-size-api-f1','pe-size-api-fe':'native-pe-size-api-fe','pe-size-api-fl':'native-pe-size-api-fl','pe-size-len-f0':'native-pe-size-len-f0','pe-size-len-f1':'native-pe-size-len-f1','pe-size-len-fe':'native-pe-size-len-fe','pe-size-len-fl':'native-pe-size-len-fl','oe-read-api':'native-oe-read-api','pe-read-api':'native-pe-read-api','oe-read-len':'native-oe-read-len','pe-read-len':'native-pe-read-len','ou-meta-len':'native-ou-meta-len','pu-meta-len':'native-pu-meta-len','ou-sid-range':'native-ou-sid-range','pu-sid-range':'native-pu-sid-range','ou-sid-valid':'native-ou-sid-valid','pu-sid-valid':'native-pu-sid-valid','ou-sid-size':'native-ou-sid-size','pu-sid-size':'native-pu-sid-size','own-token-open':'native-own-token-open','par-token-open':'native-par-token-open','oe-meta-len':'native-oe-meta-len','pe-meta-len':'native-pe-meta-len','sid-not-equal':'native-sid-not-equal','own-elevated':'native-own-elevated','par-elevated':'native-par-elevated','own-token-close':'native-own-token-close','par-token-close':'native-par-token-close','pp-alive':'native-pp-alive','pp-snapshot':'native-pp-snapshot','pp-first':'native-pp-first','pp-relation':'native-pp-relation','pp-enum':'native-pp-enum','pp-image':'native-pp-image','pp-late':'native-pp-late','arg-count':'native-arg-count','arg-pid':'native-arg-pid','arg-root':'native-arg-root','arg-folder':'native-arg-folder','arg-uuid':'native-arg-uuid','parent-open':'native-parent-open','self-path':'native-self-path','self-open':'native-self-open','parent-late':'native-parent-late','self-recheck':'native-self-recheck','self-close':'native-self-close','parent-close':'native-parent-close'} as const;
export type RegistryFailurePhase = 'helper-admission'|'helper-prepin'|'helper-transport'|'helper-postpin'|typeof nativeReasons[keyof typeof nativeReasons]|'native-other';
export class RegistryProofFailure extends Error {
 constructor(readonly phase:RegistryFailurePhase){super('Registry proof refused.');}
}
export async function observePackagedToken(root: string) {
 let phase:RegistryFailurePhase='helper-admission';
 try {
 if(invoked)throw Error('Registry proof is one-shot.');
 invoked=true;
 const deadline=performance.now()+bound;
 if(typeof HUB_DIAGNOSTIC_REGISTRY_PROOF!=='boolean'||!HUB_DIAGNOSTIC_REGISTRY_PROOF||
 typeof HUB_DIAGNOSTIC_REGISTRY_SHA!=='string'||!(/^[0-9a-f]{64}$/).test(HUB_DIAGNOSTIC_REGISTRY_SHA)||
 typeof HUB_DIAGNOSTIC_SETUP_RUN!=='string'||process.platform!=='win32'||process.arch!=='x64'||
 process.versions.electron!=='44.5.1'||!app.isPackaged||!app.isReady())throw Error('Registry fixture not admitted.');
 const expected=HUB_DIAGNOSTIC_REGISTRY_SHA;
 const home=await physicalFS.promises.realpath(app.getPath('home'));
 const local=path.win32.join(home,'AppData','Local');
 if((await physicalFS.promises.realpath(local)).toLowerCase()!==local.toLowerCase())throw Error('Registry fixture not admitted.');
 await assertPlainAncestors(root);
 const args=fixtureArgs({pid:process.pid,root,local,run:HUB_DIAGNOSTIC_SETUP_RUN});
 const dir=path.win32.join(path.win32.dirname(process.execPath),'resources');
 if(!path.win32.isAbsolute(dir)||dir.toLowerCase()!==process.resourcesPath.toLowerCase())throw Error('Registry fixture not admitted.');
 const image=path.win32.join(dir,file);
 const checkImage=async()=>{
  await assertPlainAncestors(image);
  const named=await physicalFS.promises.lstat(image,{bigint:true});
  if(!named.isFile()||named.isSymbolicLink()||named.nlink!==1n||named.ino===0n||named.size<256n||named.size>1024n*1024n||
  physicalFS.realpathSync.native(image).toLowerCase()!==image.toLowerCase())throw Error('Registry fixture not admitted.');
  const fd=await physicalFS.promises.open(image,'r');
  try{
   const a=await fd.stat({bigint:true}),again=await physicalFS.promises.lstat(image,{bigint:true});
   if(!a.isFile()||a.nlink!==1n||a.ino===0n||a.dev!==named.dev||a.ino!==named.ino||a.size!==named.size||
   a.dev!==again.dev||a.ino!==again.ino||a.size!==again.size)throw Error('Registry fixture not admitted.');
   const bytes=Buffer.alloc(Number(a.size)+1);
   const {bytesRead}=await fd.read(bytes,0,bytes.length,0);
   const b=await fd.stat({bigint:true});
   if(bytesRead!==Number(a.size)||b.ino!==a.ino||b.dev!==a.dev||b.size!==a.size||b.mtimeNs!==a.mtimeNs||
   createHash('sha256').update(bytes.subarray(0,bytesRead)).digest('hex')!==expected)throw Error('Registry fixture not admitted.');
   return {dev:a.dev,ino:a.ino,mtime:a.mtimeNs,size:a.size};
  }finally{await fd.close();}
 };
 phase='helper-prepin';
 const before=await checkImage();
 if(performance.now()>=deadline)throw Error('Registry observation incomplete.');
 phase='helper-transport';
 const result=await new Promise<{status:number,stdout:string}>((resolve,reject)=>{
  const child=spawn(image,args,{cwd:dir,shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let refused=false,expired=false,exitCode:number|undefined,seen=0;const chunks:Buffer[]=[];
  const timer=setTimeout(()=>{expired=true;},Math.max(0,deadline-performance.now()));
  child.on('error',()=>{refused=true;});
  child.stdout.on('error',()=>{refused=true;});
  child.stderr.on('error',()=>{refused=true;});
  child.stdout.on('data',(chunk:Buffer)=>{if(expired||refused)return;seen+=chunk.length;if(seen>16){refused=true;return;}chunks.push(chunk);});
  child.stderr.on('data',()=>{refused=true;});
  child.once('exit',(code,signal)=>{if(signal===null&&(code===0||code===2||code===3))exitCode=code;});
  child.once('close',(code,signal)=>{
    clearTimeout(timer);
    expired||=performance.now()>=deadline;
    if(expired||refused||signal!==null||exitCode===undefined||code!==exitCode){reject(Error('Registry observation incomplete.'));return;}
    const bytes=Buffer.concat(chunks,seen);
    if(bytes.some(x=>x<0x20||x>0x7e)){reject(Error('Registry observation incomplete.'));return;}
    resolve({status:code,stdout:bytes.toString('ascii')});
  });
 });
 phase='helper-postpin';
 const after=await checkImage();
 if(before.dev!==after.dev||before.ino!==after.ino||before.size!==after.size||before.mtime!==after.mtime||performance.now()>=deadline)
 throw Error('Registry observation incomplete.');
 phase=result.status===2&&Object.hasOwn(nativeReasons,result.stdout)?nativeReasons[result.stdout as keyof typeof nativeReasons]:'native-other';
 return parseTokenAdmissionFixtureResult(result);
 }catch{throw new RegistryProofFailure(phase);}
}
