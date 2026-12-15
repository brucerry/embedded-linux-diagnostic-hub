import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { frame, COUNT, COMMAND } from './payload.mjs';
export async function openFixture(dependencyRoot, heldCase=null) {
if(heldCase && (typeof heldCase.command!=='string'||heldCase.command===COMMAND||!/^printf hub-cancel-[a-f0-9]{16}$/.test(heldCase.command))) throw Error('invalid held command');
let heldAccepted=false;
const { Server, utils } = createRequire(dependencyRoot + '/package.json')('ssh2');
const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type:'pkcs1',format:'pem' });
const fingerprint = createHash('sha256').update(utils.parseKey(key).getPublicSSH()).digest('hex');
const connections=new Set();
let completed = 0, closing;
const server = new Server({hostKeys:[key]}, peer => {
  connections.add(peer);
  peer.on('error',()=>{});
  peer.once('close',()=>connections.delete(peer));
  peer.on('authentication', a => { if(a.method==='password' && a.username==='fixture' && a.password==='loopback-test-only') a.accept(); else a.reject(); });
  peer.on('ready',()=>peer.on('session',accept=>accept().on('exec',(start,reject,request)=>{
    if(heldCase && request.command===heldCase.command){
      if(heldAccepted)return reject();
      heldAccepted=true;
      const stream=start();
      stream.on('error',()=>{});
      heldCase.observer.begin(heldCase.operation,stream);
      stream.resume(); // Drain unused stdin so SSH2 can emit channel close.
      void heldCase.observer.writeOnce(frame(0)).catch(()=>{
        heldCase.observer.markFixtureClosing();
        stream.close();
      });
      return;
    }
    if(request.command!==COMMAND) return reject();
    const stream=start();
    stream.on('error',()=>{});
    void (async()=>{
      for(let i=0;i<COUNT;i++) {
        if(stream.destroyed) throw Error('prematurely closed');
        if(!stream.write(frame(i))) {
          const abort=new AbortController();
          const close=()=>abort.abort();
          stream.once('close',close);
          try { await once(stream,'drain',{signal:abort.signal}); } finally { stream.off('close',close); }
        }
      }
      completed++;
      stream.exit(0);
      stream.end();
    })().catch(()=>stream.close());
  })));
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
return {
  host:'127.0.0.1', port:server.address().port, username:'fixture', password:'loopback-test-only',
  fingerprintHex:fingerprint, fingerprintDisplay:'SHA256:'+Buffer.from(fingerprint,'hex').toString('base64').replace(/=+$/,''),
  completed:()=>completed, remainingPeers:()=>connections.size,
  close() {
    return closing ??= (async()=>{
      heldCase?.observer.markFixtureClosing();
      const peers=[...connections].map(c=>{const closed=new Promise(r=>c.once('close',r));c.end();return closed;});
      await Promise.all([...peers,new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))]);
    })();
  }
};
}
