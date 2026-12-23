'use strict';
// Diagnostic draft only. Bind a single fresh extracted payload before the
// time-sensitive button dispatch; do not infer process ownership or success.
const fs=require('node:fs');
const p=require('node:path');
const {createHash}=require('node:crypto');
const bounded=(x,limit)=>Number.isSafeInteger(x)&&x>=0&&x<=limit;
const hash=/^[a-f0-9]{64}$/;
function stamp(s){return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs,s.nlink,s.mode].join(':');}
function plain(abs,dir){const st=fs.lstatSync(abs,{bigint:true});if(st.isSymbolicLink()||!(dir?st.isDirectory():st.isFile()&&st.nlink===1n)||fs.realpathSync.native(abs).toLowerCase()!==abs.toLowerCase())throw Error('unverified-name');return st;}
function read(abs,limit,retain=false){const a=plain(abs,false);if(a.size>BigInt(limit))throw Error('size');const fd=fs.openSync(abs,'r');try{if(stamp(fs.fstatSync(fd,{bigint:true}))!==stamp(a))throw Error('identity');let bytes=0;const h=createHash('sha256'),parts=[],buf=Buffer.alloc(65536);for(;;){const n=fs.readSync(fd,buf,0,buf.length,null);if(!n)break;bytes+=n;if(bytes>limit||BigInt(bytes)>a.size)throw Error('size');const x=buf.subarray(0,n);h.update(x);if(retain)parts.push(Buffer.from(x));}if(BigInt(bytes)!==a.size||stamp(plain(abs,false))!==stamp(a)||stamp(fs.fstatSync(fd,{bigint:true}))!==stamp(a))throw Error('changed');return {bytes,sha256:h.digest('hex'),...(retain?{body:Buffer.concat(parts)}:{})};}finally{try{fs.closeSync(fd);}catch{throw Error('read-close-unconfirmed');}}}
function snapshot(temp){plain(temp,true);const it=fs.opendirSync(temp);const map=new Map();let count=0;try{for(let row;(row=it.readSync())!==null;){if(++count>512)throw Error('namespace-bound');if(!/^ns[a-z0-9]+\.tmp$/i.test(row.name))continue;if(!row.isDirectory()||row.isSymbolicLink())throw Error('unexpected-namespace');const st=plain(p.join(temp,row.name),true);if(st.ino===0n||st.birthtimeNs<=0n)throw Error('namespace-identity-unknown');const key=row.name.toLowerCase();if(map.has(key))throw Error('ambiguous-name');map.set(key,{name:row.name,id:`${st.dev}:${st.ino}:${st.birthtimeNs}`});}}finally{try{it.closeSync();}catch{throw Error('namespace-close-unconfirmed');}}return map;}
function chooseFresh(before,after){const result=[];for(const [k,row] of after){const old=before.get(k);if(old&&old.id!==row.id)throw Error('replaced-namespace');if(!old)result.push(row);}if(result.length!==1)throw Error(result.length===0?'fresh-namespace-absent':'fresh-namespace-multiple');return result[0];}
function bind(temp,before,expected){if(!hash.test(expected))throw Error('manifest-digest');const entry=chooseFresh(before,snapshot(temp)),dir=p.join(temp,entry.name),payload=p.join(dir,'payload');plain(dir,true);plain(payload,true);plain(p.join(payload,'resources'),true);const m=read(p.join(payload,'diagnostic-hub-setup-payload.json'),4194304,true);if(m.sha256!==expected)throw Error('manifest-digest');const meta=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(m.body));return {dir,payload,meta,entry,manifestSHA256:m.sha256};}
// The raw descriptor is not returned to a log. Accept only the exact manifest
// identity and the two required named members; do not claim loaded-image proof.
function expectedNamed(bound,commit,version){const {files,...meta}=bound.meta;
const expected={schemaVersion:1,product:'dev.diagnostichub.desktop',layout:'windows-nsis',platform:'win32',arch:'x64',version,sourceCommit:commit,entryPoint:'Diagnostic Hub.exe'};
if(Object.keys(meta).length!==Object.keys(expected).length||Object.entries(expected).some(([k,v])=>meta[k]!==v)||!Array.isArray(files)||files.length===0||files.length>=20000)throw Error('manifest-shape');
const indexed=new Map();for(const row of files){if(!row||row.kind!=='file'||typeof row.path!=='string'||row.path.length>1024||!row.path.split('/').every(x=>x&&x!=='.'&&x!=='..'&&!/[<>:"|?*\\\x00-\x1f\x7f]|[. ]$/.test(x))||!bounded(row.bytes,2147483648)||!hash.test(row.sha256))throw Error('member-shape');const key=row.path.toLowerCase();if(indexed.has(key))throw Error('duplicate-member');indexed.set(key,row);}
return ['Diagnostic Hub.exe','resources/app.asar'].map(name=>{const exp=indexed.get(name.toLowerCase());if(!exp||exp.path!==name||!bounded(exp.bytes,536870912)||exp.bytes===0)throw Error('member-missing');return {relativePath:name,size:exp.bytes,sha256:exp.sha256};});}
function verifyNamed(bound,commit,version){for(const exp of expectedNamed(bound,commit,version)){const obs=read(p.join(bound.payload,...exp.relativePath.split('/')),exp.size);if(obs.bytes!==exp.size||obs.sha256!==exp.sha256)throw Error('member-mismatch');}return true;}

module.exports={snapshot,chooseFresh,bind,expectedNamed,verifyNamed,read,plain};
