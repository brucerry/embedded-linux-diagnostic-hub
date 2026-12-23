// Isolated proof bundle entry, never part of ordinary product main.
import { app } from 'electron';
import path from 'node:path';
import { physicalFS } from './physical-fs';
import { assertPlainAncestors } from './setup-paths';
import { observePackagedToken, RegistryProofFailure, type RegistryFailurePhase } from './windows-diagnostic-registry';
declare const HUB_DIAGNOSTIC_REGISTRY_PROOF: boolean;
declare const HUB_DIAGNOSTIC_SETUP_RUN: string;
const fs=physicalFS.promises;
const nonce=app.commandLine.getSwitchValue('hub-registry-proof-nonce');
const fail=()=>Error('Registry proof channel refused.');
async function directory(p:string) {
 await assertPlainAncestors(p);
 const d=await fs.lstat(p,{bigint:true});
 if(!d.isDirectory()||d.isSymbolicLink()||d.ino===0n||
 (await fs.realpath(p)).toLowerCase()!==p.toLowerCase())throw fail();
 return {dev:d.dev,ino:d.ino};
}
const match=(a:{dev:bigint,ino:bigint},b:{dev:bigint,ino:bigint})=>a.dev===b.dev&&a.ino===b.ino;
async function main(){
 if(HUB_DIAGNOSTIC_REGISTRY_PROOF!==true||!app.isPackaged||process.platform!=='win32'||process.arch!=='x64'||
 process.versions.electron!=='44.5.1'||!app.commandLine.hasSwitch('hub-registry-token-proof')||
 !/^[a-f0-9]{32}$/.test(nonce)||!(/^[1-9][0-9]{0,20}$/).test(HUB_DIAGNOSTIC_SETUP_RUN))throw fail();
 const home=await fs.realpath(app.getPath('home'));
 const local=path.win32.join(home,'AppData','Local');
 await directory(local);
 const root=path.win32.join(local,'HubObservedSetup-'+HUB_DIAGNOSTIC_SETUP_RUN);
 const channel=path.win32.join(local,'HubRegistryProof-'+HUB_DIAGNOSTIC_SETUP_RUN+'-'+nonce);
 const profile=path.win32.join(channel,'profile');
 const ch=await directory(channel),pr=await directory(profile);
 if((await fs.readdir(profile)).length!==0)throw fail();
 if((await fs.readdir(channel)).join(',')!=='profile')throw fail();
 const guard=async()=>{if(!match(ch,await directory(channel))||!match(pr,await directory(profile)))throw fail()};
 const write=async(leaf:string,body:string)=>{
  await guard();const p=path.win32.join(channel,leaf);const fd=await fs.open(p,'wx',0o600);
  try{await fd.writeFile(body,'ascii');await fd.sync();const a=await fd.stat({bigint:true}),b=await fs.lstat(p,{bigint:true});
   if(!a.isFile()||a.nlink!==1n||a.ino===0n||!match(a,b)||b.isSymbolicLink()||a.size!==BigInt(body.length))throw fail();
  }finally{await fd.close()}await guard();
 };
 const read=async(leaf:string,body:string)=>{
  await guard();const p=path.win32.join(channel,leaf);let b;
  try{b=await fs.lstat(p,{bigint:true})}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return false;throw e}
  if(!b.isFile()||b.isSymbolicLink()||b.nlink!==1n||b.size!==BigInt(body.length))throw fail();
  const fd=await fs.open(p,'r');
  try{const a=await fd.stat({bigint:true});const data=Buffer.alloc(body.length+1);let total=0;
   while(total<data.length){const {bytesRead}=await fd.read(data,total,data.length-total,total);if(!bytesRead)break;total+=bytesRead;}
   const end=await fd.stat({bigint:true});const after=await fs.lstat(p,{bigint:true});
   if(!a.isFile()||a.nlink!==1n||a.size!==BigInt(body.length)||!match(a,b)||!match(a,end)||end.size!==a.size||!match(a,after)||after.isSymbolicLink()||after.size!==a.size||total!==body.length||!data.subarray(0,total).equals(Buffer.from(body,'ascii')))throw fail();
  }finally{await fd.close()}await guard();return true;
 };
 app.setPath('userData',profile);app.setPath('sessionData',profile);
 await app.whenReady();await guard();
 const packet=(phase:string)=>'HUB_REGISTRY_PROOF_V1 '+phase+' '+HUB_DIAGNOSTIC_SETUP_RUN+' '+nonce+' '+process.pid;
 await write('ready.txt',packet('ready'));
 const deadline=performance.now()+10000;let acknowledged=false;
 while(performance.now()<deadline){if(await read('ack.txt',packet('ack'))){acknowledged=true;break;}await new Promise(resolve=>setTimeout(resolve,50));}
 if(!acknowledged||performance.now()>=deadline)throw fail();
 // Classification only after exact ACK succeeded. No failed category can become a result.
 let failure:RegistryFailurePhase='helper-admission';
 let positive:'token-admitted';
 try{
  const outcome=await observePackagedToken(root);
  if(outcome!=='token-admitted')throw fail();
  positive=outcome;
 }catch(e){
  if(e instanceof RegistryProofFailure)failure=e.phase;
  try{
   // Exclusive, closed bytes first; a separate exclusive directory is the atomic commit marker.
   // No rename, replacement, hard link or removal on either successful or uncertain publication.
   if(!(['helper-admission','helper-prepin','helper-transport','helper-postpin','native-self-info','native-self-module','native-self-mapped','native-self-final','native-self-name','native-self-size','native-ou-size-api','native-pu-size-api','native-ou-size-len','native-pu-size-len','native-ou-read-api','native-pu-read-api','native-ou-read-len','native-pu-read-len','native-oe-size-api-f0','native-oe-size-api-f1','native-oe-size-api-fe','native-oe-size-api-fl','native-oe-size-len-f0','native-oe-size-len-f1','native-oe-size-len-fe','native-oe-size-len-fl','native-pe-size-api-f0','native-pe-size-api-f1','native-pe-size-api-fe','native-pe-size-api-fl','native-pe-size-len-f0','native-pe-size-len-f1','native-pe-size-len-fe','native-pe-size-len-fl','native-oe-read-api','native-pe-read-api','native-oe-read-len','native-pe-read-len','native-ou-meta-len','native-pu-meta-len','native-ou-sid-range','native-pu-sid-range','native-ou-sid-valid','native-pu-sid-valid','native-ou-sid-size','native-pu-sid-size','native-own-token-open','native-par-token-open','native-oe-meta-len','native-pe-meta-len','native-sid-not-equal','native-own-elevated','native-par-elevated','native-own-token-close','native-par-token-close','native-pp-alive','native-pp-snapshot','native-pp-first','native-pp-relation','native-pp-enum','native-pp-image','native-pp-late','native-arg-count','native-arg-pid','native-arg-root','native-arg-folder','native-arg-uuid','native-parent-open','native-self-path','native-self-open','native-parent-late','native-self-recheck','native-self-close','native-parent-close','native-other'] as readonly string[]).includes(failure))throw fail();
   await write('refusal.pending',packet('refusal-'+failure));
   await guard();
   const committed=path.win32.join(channel,'refusal.complete');
   await fs.mkdir(committed);
   const committedIdentity=await directory(committed);
   if((await fs.readdir(committed)).length!==0||!match(committedIdentity,await directory(committed)))throw fail();
   await guard();
  }catch{}
  throw e;
 }
 // Never publish refusal after any possible positive result creation. Original result write unchanged.
 await write('result.txt',packet(positive));
}
void main().then(()=>app.quit(),()=>app.quit());
