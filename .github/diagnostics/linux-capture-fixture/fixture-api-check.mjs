import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { COMMAND, fixtureIdentity } from './payload.mjs';
import { openFixture } from './ssh-fixture.mjs';
const { Client }=createRequire(process.argv[2]+'/package.json')('ssh2');
const fixture=await openFixture(process.argv[2]);
let receipt;
try {
  const client=new Client();
  let verified=false;
  const closed=once(client,'close');
  try{
    client.connect({host:fixture.host,port:fixture.port,username:fixture.username,password:fixture.password,hostHash:'sha256',hostVerifier:v=>(verified=v===fixture.fingerprintHex)});
    await once(client,'ready');
    const exec=command=>new Promise((resolve,reject)=>client.exec(command,(error,stream)=>error?reject(error):resolve(stream)));
    await assert.rejects(exec('not-an-allowed-command'));
    const st=await exec(COMMAND);const h=createHash('sha256');let bytes=0;let errors=0;
    st.on('data',v=>{bytes+=v.length;h.update(v)});
    st.stderr.on('data',v=>{errors+=v.length});
    const [code]=await once(st,'close');
    const expected=fixtureIdentity();
    assert.ok(verified);assert.equal(code,0);assert.equal(errors,0);assert.equal(bytes,expected.bytes);
    assert.equal(h.digest('hex'),expected.sha256);assert.equal(fixture.completed(),1);
    receipt={verified,bytes,completed:fixture.completed(),code,errors,sha256:expected.sha256,productRuntime:false};
  }finally{client.end();await closed;}
 }finally{await fixture.close();}
assert.equal(fixture.remainingPeers(),0);
await fixture.close();
console.log(JSON.stringify({...receipt,remainingPeers:fixture.remainingPeers(),closeIdempotent:true}));
