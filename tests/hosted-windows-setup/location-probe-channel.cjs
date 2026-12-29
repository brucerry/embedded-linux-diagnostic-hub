'use strict';
// Schema-only probe check, independent of process/dispatch proof. No raw data
// may leave the diagnostic parent. Windows no-reparse/native custody remains a prerequisite.
const fs=require('node:fs');const path=require('node:path');const {read}=require('./location-prebind.cjs');
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
function fields(bytes,max){if(!Buffer.isBuffer(bytes)||bytes.length<2||bytes.length>max||bytes.length%2||bytes[0]!==255||bytes[1]!==254)throw Error('ini-format');const text=new TextDecoder('utf-16le',{fatal:true}).decode(bytes.subarray(2));const lines=text.split('\r\n');if(lines.shift()!=='[setup]'||lines.pop()!=='')throw Error('ini-shape');const out=Object.create(null);for(const line of lines){const m=/^([A-Za-z][A-Za-z0-9]*)=([^\x00-\x1f\x7f-\x9f]*)$/.exec(line);if(!m||Object.hasOwn(out,m[1]))throw Error('ini-field');out[m[1]]=m[2];}return out;}
function exactKeys(obj,keys){if(Object.keys(obj).sort().join(',')!==[...keys].sort().join(','))throw Error('ini-keys');}
function checkRequest(bytes,expected){const x=fields(bytes,16384);exactKeys(x,['operation','root','token','consent','startMenu','desktop','launch','uninstaller']);if(!eq(x.root,expected.root)||!eq(x.uninstaller,path.win32.join(expected.namespace,'Uninstall Diagnostic Hub.exe')))throw Error('request-destination');for(const [k,v] of Object.entries({operation:'probe',token:'',consent:'0',startMenu:'1',desktop:'0',launch:'0'}))if(x[k]!==v)throw Error('request-choice');return true;}
function missing(p){try{fs.lstatSync(p);return false;}catch(e){if(e.code==='ENOENT')return true;throw Error('namespace-unverified');}}
function assertFreshChannel(namespace,target){for(const p of [path.join(namespace,'setup-request.ini'),path.join(namespace,'setup-response.ini'),target])if(!missing(p))throw Error('channel-not-fresh');return true;}
function stableRequest(namespace,expected){const p=path.join(namespace,'setup-request.ini'),item=read(p,16384,true);return checkRequest(item.body,expected);}
module.exports={checkRequest,assertFreshChannel,stableRequest};
