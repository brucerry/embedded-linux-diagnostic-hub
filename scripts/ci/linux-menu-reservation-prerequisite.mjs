/** Diagnostic prerequisite only: Linux runner local socket plus product read adapter.
 * Does not instantiate or qualify the actual packaged Linux native backend. */
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {randomUUID} from 'node:crypto';
import {bindMenuRecoveryReadLease} from '../../electron/linux-menu-recovery-read-lease.ts';

assert.equal(process.platform,'linux');
assert.ok(process.getuid()>0);
const key='hub-ci-fixture-'+randomUUID(), endpoint='\0'+key, handle=createServer();
let opened=false;
try {
 await new Promise((resolve,reject)=>{
  handle.once('error',reject);
  handle.listen({path:endpoint,exclusive:true,backlog:1},resolve);
 });
 opened=true;
 assert.equal(handle.address(),endpoint);
 const identity={root:'/synthetic-ci-fixture',uid:process.getuid(),key,token:randomUUID(),
  owner:{pid:process.pid,startTicks:'synthetic-fixture',executable:process.execPath}};
 const kernel={current:async h=>{
  if(h!==handle || !handle.listening || handle.address()!==endpoint)throw Error('fixture lease not current');
  return identity;
 }};
 const startedMs=performance.now();
 const read=bindMenuRecoveryReadLease(kernel,{identity,handle},
  {startedMs,deadlineMs:startedMs+5000,now:()=>performance.now()});
 assert.deepEqual(await read(async()=> 'observed-fixture'),{status:'observed',value:'observed-fixture'});
 await new Promise((resolve,reject)=>handle.close(error=>error?reject(error):resolve()));
 opened=false;
 assert.deepEqual(await read(async()=>{throw Error('must not read');}),{status:'retain'});
 console.log('HOSTED_LOCAL_SOCKET_AND_READ_ADAPTER_PREREQUISITE_PASS');
} finally {
 if(opened) await new Promise((resolve,reject)=>handle.close(error=>error?reject(error):resolve()));
}
