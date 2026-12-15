import net from 'node:net';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export function x11CookieSetup(cookie) {
 assert.match(cookie,/^[a-f0-9]{32}$/);
 const name=Buffer.from('MIT-MAGIC-COOKIE-1','ascii'), token=Buffer.from(cookie,'hex');
 const request=Buffer.alloc(12+Math.ceil(name.length/4)*4+token.length);
 request[0]=0x6c; request.writeUInt16LE(11,2); request.writeUInt16LE(name.length,6); request.writeUInt16LE(token.length,8);
 name.copy(request,12); token.copy(request,request.length-token.length);
 return request;
}
export function probeLocal(path,cookie){
 return new Promise(resolve=>{
  const client=net.createConnection({path}); let head=Buffer.alloc(0);
  const finish=x=>{client.destroy();resolve(x);};
  client.once('connect',()=>client.write(x11CookieSetup(cookie)));
  client.setTimeout(650,()=>finish(false)); client.once('error',()=>finish(false));client.once('end',()=>finish(false));
  client.on('data',buf=>{head=Buffer.concat([head,buf.subarray(0,8-head.length)]);if(head.length===8)finish(head[0]===1&&head.readUInt16LE(2)===11&&head.readUInt16LE(6)>0);});
 });
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const display=/^:([0-9]{1,3})$/.exec(process.argv[2]??'')?.[1];
  assert(display&&Number(display)>=181&&Number(display)<200);
  const token=readFileSync(0,'ascii').trim();assert.match(token,/^[a-f0-9]{32}$/);
  process.exitCode=await probeLocal('/tmp/.X11-unix/X'+display,token)?0:1;
 }catch{process.exitCode=1}
}
