'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {O_RDONLY,O_DIRECTORY,O_NOFOLLOW,O_NONBLOCK}=fs.constants;
function sealedFixture({meta,raw,result},id,command) {
 const ok=(x,m)=>{if(!x)throw Error(m)};
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const crc=(bytes)=>{let n=0xffffffff;for(const b of bytes){n^=b;for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0)}return ((n^0xffffffff)>>>0).toString(16).padStart(8,'0')};
 const b64='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
 function decode(s){
  ok(typeof s==='string'&&s.length<=128&&/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(s),'encoding');
  const out=[];let bits=0,n=0;for(const c of s.replace(/=+$/,'')){n=(n<<6)|b64.indexOf(c);bits+=6;if(bits>=8){bits-=8;out.push((n>>>bits)&255)}}
  ok(out.length&&!(n&((1<<bits)-1)),'noncanonical encoding');return out;
 }
 ok(typeof raw==='string'&&raw.length<=8192&&/^[\x20-\x7e\n]+$/.test(raw)&&raw.endsWith('\n')&&meta.offset===raw.length,'journal length or boundary');
 const c=meta.capture;ok(c?.schema===1&&c.id===id&&Number.isSafeInteger(c.sequence)&&c.sequence>0&&c.header?.command===command&&c.header.transport==='ssh','capture identity');
 ok(c.state==='complete'&&c.pendingObservation===null&&c.failure===null&&c.committedBytes===96&&c.observedBytes===96,'sealed counters');
 ok(result?.completion==='exit'&&result.exitCode===0&&result.truncated===false,'outcome');
 const rows=raw.slice(0,-1).split('\n');ok(rows.length<=8&&rows.length===c.committedFrames,'frame count');
 const limits={stdout:64,stderr:32}, totals={stdout:0,stderr:0};let obs=0,pos=0,shape,first,last;
 for(const row of rows){const x=JSON.parse(row);
  ok(eq(Object.keys(x).sort(),['bytes','crc32','observation','offset','receivedAt','stream','totalBytes']),'frame keys');
  const b=decode(x.bytes), t=x.receivedAt;
  ok(Object.hasOwn(limits,x.stream)&&Number.isInteger(x.totalBytes)&&x.totalBytes>=pos+b.length&&x.totalBytes<=limits[x.stream]&&x.observation===obs&&x.offset===pos,'frame ranges');
  ok(typeof t==='string'&&!Number.isNaN(Date.parse(t))&&new Date(t).toISOString()===t,'receive time');
  first??=t;last=t;
  const next=[x.stream,x.totalBytes,t];ok(!shape||eq(shape,next),'observation boundary');shape=next;
  ok(b.every(v=>v===(x.stream==='stdout'?65:66))&&x.crc32===crc(b),'contents or CRC');
  totals[x.stream]+=b.length;pos+=b.length;if(pos===x.totalBytes){obs++;pos=0;shape=null}
 }
 ok(pos===0&&obs===c.observations&&eq(totals,limits)&&first===c.firstReceivedAt&&last===c.lastReceivedAt,'final counters');
 return {completion:'exit',bytes:96};
}
const same=(a,b)=>['dev','ino','size','mtimeNs','ctimeNs','nlink','uid'].every(k=>a[k]===b[k]);
function readSealedFixture(profile,id,command,pin){
 if(process.platform!=='linux'||!path.isAbsolute(profile)||fs.realpathSync(profile)!==profile||
  !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id))throw Error('fixture path');
 const opened=[], paths=[];
 try{
  const at=(fd,name)=>'/proc/self/fd/'+fd+'/'+name;
  function open(p,dir,cap){
   const fd=fs.openSync(p,O_RDONLY|O_NOFOLLOW|O_NONBLOCK|(dir?O_DIRECTORY:0)); opened.push(fd);
   const stat=fs.fstatSync(fd,{bigint:true});
   if(stat.uid!==BigInt(process.getuid())||(!dir&&(!stat.isFile()||stat.nlink!==1n||stat.size<1n||stat.size>BigInt(cap)))||
     (dir&&(!stat.isDirectory()||(stat.mode&0o022n)!==0n)))throw Error('fixture file access');
   paths.push({p,fd,stat});
   return {fd,stat};
  }
  const root=open(profile,true);
  if((root.stat.mode&0o077n)!==0n)throw Error('fixture profile must be private');
  const store=open(at(root.fd,'captures-v1'),true);
  const record=open(at(store.fd,id),true);
  function read(name,cap){
   const {fd,stat}=open(at(record.fd,name),false,cap);
   const buf=Buffer.alloc(Number(stat.size));let off=0;
   while(off<buf.length){const n=fs.readSync(fd,buf,off,buf.length-off,off);if(!n)throw Error('fixture file shortened');off+=n}
   return new TextDecoder('utf-8',{fatal:true}).decode(buf);
  }
  const meta=JSON.parse(read('meta.json',32768)),raw=read('raw.jsonl',8192),result=JSON.parse(read('result.json',32768));
  if(pin){const a=require('node:assert/strict');a.deepEqual(meta.capture,pin.record);a.deepEqual(result,pin.result);}
  const receipt=sealedFixture({meta,raw,result},id,command);
  for(const {p,fd,stat} of paths) if(!same(stat,fs.fstatSync(fd,{bigint:true}))||!same(stat,fs.lstatSync(p,{bigint:true})))throw Error('fixture identity changed');
  return receipt;
 }finally{for(const fd of opened.reverse())fs.closeSync(fd)}
}
module.exports={readSealedFixture};
