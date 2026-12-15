import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {bindForcedWitness} from './admission.mjs';
import {frameStartTicks} from './identity.mjs';

const helper=fileURLToPath(new URL('./bridge.py',import.meta.url));
const hex=/^[a-f0-9]{64}$/;
async function exchange(req) {
  const p=spawn('/usr/bin/python3',['-B',helper],{stdio:['pipe','pipe','ignore'],timeout:5000});
  return new Promise((resolve,reject)=>{
    const parts=[];let size=0;
    p.stdout.on('data',c=>{
      size+=c.length;
      if(size>1024){p.stdout.destroy();reject(new Error('oversize force receipt'));return;}
      parts.push(c);
    });
    p.on('error',reject);
    p.stdin.on('error',reject);
    p.on('close',(code,sig)=>{
      if(code!==0||sig||size>1024){reject(new Error('force helper refused or failed'));return;}
      try{resolve(JSON.parse(Buffer.concat(parts).toString('utf8')));}catch(e){reject(e);}
    });
    p.stdin.end(JSON.stringify(req));
  });
}
export async function packagedForceExit(args,run=exchange) {
  const {root,launcher,subject,asarSHA256}=args;
  assert.equal(root,process.env.HOME);
  assert.equal(process.env.HUB_FORCED_PIN_ASAR_SHA256,asarSHA256);
  assert(hex.test(asarSHA256));
  const witness=await bindForcedWitness(args);
  const launcherTicks=frameStartTicks(await readFile('/proc/'+launcher.pid+'/stat','utf8'),launcher.pid);
  const req={launcher:launcher.pid,target:witness.mainPid,launcherTicks,targetTicks:witness.startTicks,
    boot:witness.bootId,scope:'hosted-exact-hub-fixture',root,asarSHA256};
  const answer=await run(req);
  assert.deepEqual(answer,{kind:'hosted-owned-pidfd-exited',requestedSignal:'SIGKILL',exitReady:true,qualified:false});
  return Object.freeze({...witness,launcherStartTicks:launcherTicks,kind:'pidfd-exit',signal:'SIGKILL',ready:true,qualified:false});
}
