'use strict';
const { readFileSync, realpathSync, lstatSync, writeFileSync }=require('node:fs');
const path=require('node:path');
const { createHash }=require('node:crypto');
const { syncBuiltinESMExports }=require('node:module');
const expected='e277b7378931b74392015f5ad6b1d744dcd8a347baa4480350a75ebeab8d8e3d';
const hash=(f)=>createHash('sha256').update(readFileSync(f)).digest('hex');
function gate(shell, argv, tool, approvedPath, sha) {
 if (!Array.isArray(argv) || !argv.includes(path.resolve('build/windows-setup.nsi'))) throw Error('not frozen setup request');
 if(shell!==false || !lstatSync(tool).isFile() || lstatSync(tool).isSymbolicLink() ||
    realpathSync(tool)!==approvedPath || hash(tool)!==sha) throw Error('unexpected NSIS compiler');
}
module.exports={gate,hash};
if (process.env.HUB_BIND_SETUP==='1' && process.platform==='win32') {
 const cp=require('node:child_process'), spawn=cp.spawn;
 const target=path.resolve('build/windows-setup.nsi');
 const approved=process.env.HUB_BOUND_COMPILER, receipt=process.env.HUB_BIND_RECEIPT;
 if(process.env.ELECTRON_BUILDER_NSIS_DIR!==undefined || !approved || !receipt) throw Error('wrong compiler environment');
 let seen=false;
 cp.spawn=function(tool,argv,opt) {
  if(!Array.isArray(argv)||!argv.includes(target)) return Reflect.apply(spawn,this,arguments);
  if(seen) throw Error('duplicate compiler request');
  gate(opt?.shell,argv,tool,approved,expected);
  seen=true;
  const child=Reflect.apply(spawn,this,arguments);
  child.once('exit',(code,signal)=>{
   if(code===0&&signal===null&&hash(approved)===expected) writeFileSync(receipt,JSON.stringify({
    memberSha:expected, requestMatched:true, compilerExit:0, binaryHeldByController:true, kernelImageIdentityMeasured:false, installerExecuted:false, releaseAcceptance:false
   })+'\n',{flag:'wx'});
  });
  return child;
 };
 syncBuiltinESMExports();
}
