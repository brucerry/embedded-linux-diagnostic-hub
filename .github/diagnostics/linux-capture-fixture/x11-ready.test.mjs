import {test} from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {probeLocal,x11CookieSetup} from './x11-ready.mjs';
const token='a'.repeat(32);
test('auth setup frame has exact name, cookie and lengths',()=>{
 const b=x11CookieSetup(token);assert.equal(b.length,48);assert.equal(b.readUInt16LE(6),18);assert.equal(b.readUInt16LE(8),16);assert.equal(b.subarray(12,30).toString(),'MIT-MAGIC-COOKIE-1');assert.equal(b.subarray(32).toString('hex'),token);assert.throws(()=>x11CookieSetup('invalid'));
});
test('local Unix socket only counts an accepted X11 setup',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'x11-owned-'));const socket=path.join(dir,'fixture');let accept=true;
 const server=net.createServer(conn=>conn.once('data',data=>{assert.deepEqual(data,x11CookieSetup(token));const b=Buffer.alloc(8);b[0]=accept?1:0;b.writeUInt16LE(11,2);b.writeUInt16LE(1,6);conn.end(b);}));
 try{await new Promise(r=>server.listen(socket,r));assert.equal(await probeLocal(socket,token),true);accept=false;assert.equal(await probeLocal(socket,token),false);}
 finally{await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});}
});
