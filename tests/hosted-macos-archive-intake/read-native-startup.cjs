'use strict';
const fs=require('node:fs');
const {spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {readOwnedStartup}=require('./reader.cjs');
function hashBoundImage(file){
  if(fs.realpathSync(file)!==file) throw Error('path');
  const st=fs.lstatSync(file,{bigint:true});
  if(!st.isFile()||st.nlink!==1n||st.size<=0n||st.size>134217728n)throw Error('file');
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  const same=s=>['dev','ino','ctimeNs','mtimeNs','size','mode','uid','nlink'].every(k=>s[k]===st[k]);
  try{
    if(!same(fs.fstatSync(fd,{bigint:true})))throw Error('changed');
    const sha=createHash('sha256'),buf=Buffer.alloc(65536);
    let left=Number(st.size);
    while(left>0){
      const n=fs.readSync(fd,buf,0,Math.min(left,buf.length),null);
      if(!n)throw Error('short');
      sha.update(buf.subarray(0,n));left-=n;
    }
    if(!same(fs.fstatSync(fd,{bigint:true}))||!same(fs.lstatSync(file,{bigint:true})))throw Error('changed');
    return sha.digest('hex');
  }finally{fs.closeSync(fd);}
}
function nativePort(witness,identity,invoke=spawnSync,hash=hashBoundImage){
  return ()=>{
    try{
      // The helper compares the actual live NSRunningApplication PID, birth and executable
      // path with independently pinned input. Hash the selected executable between checks.
      const args=['--verify-runtime',String(identity.pid),identity.birth,identity.executable];
      const verify=()=>{
        const r=invoke(witness,args,{encoding:'utf8',timeout:3000,maxBuffer:4096});
        if(r.status!==0||r.error||r.stderr)return false;
        const x=JSON.parse(r.stdout);
        return x?.outcome==='runtime-identity-matched'&&Object.keys(x).length===1;
      };
      if(!verify()||hash(identity.executable)!==identity.sha256||!verify())return null;
      return {...identity};
    }catch{return null;}
  };
}
if(require.main===module){
  let result={status:'unavailable',reached:null,qualifying:false};
  try {
    const [dir,nonce,witness,pid,birth,executable,sha256]=process.argv.slice(2);
    if(process.argv.length===9&&process.platform==='darwin'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'&&
       process.env.GITHUB_ACTIONS==='true'&&fs.realpathSync(witness)===witness){
      const identity={pid:Number(pid),birth,executable,sha256};
      result=readOwnedStartup(dir,nonce,identity,nativePort(witness,identity));
    }
  }catch{}
  process.stdout.write(JSON.stringify(result)+'\n');
}
module.exports={nativePort,hashBoundImage};
