'use strict';
const a=require('node:assert/strict');
const {once}=require('node:events');
const {setTimeout:sleep}=require('node:timers/promises');
const {test}=require('node:test');
const {openPeer,first,second}=require('./console-cancel-peer.cjs');
const dep=require(process.env.HUB_PEER_SSH2);
async function until(fn){
    for(let i=0;i<100;i++){if(fn())return;await sleep(15);}
    throw Error('Expected local SSH handshake/receipt did not arrive');
}
async function run(t,mode){
    const p=await openPeer(dep);
    const c=new dep.Client();
    c.on('error',()=>{});
    t.after(async()=>{c.end();await p.close();});
    const wantReady=once(c,'ready',{signal:AbortSignal.timeout(3000)});
    c.connect({host:'127.0.0.1',port:p.port,username:p.account,password:p.password,
        hostVerifier:key=>key.equals(p.publicKey),readyTimeout:2000});
    await wantReady;
    const ch=await new Promise((resolve,reject)=>c.shell({term:'xterm'},(e,s)=>e?reject(e):resolve(s)));
    let out='';
    ch.on('data',x=>{out+=x;});
    await until(()=>out.includes('hub-fixture:/# '));
    ch.write('\r');
    ch.write(first.slice(0,7));ch.write(first.slice(7)+'\r\n');
    await until(()=>out.includes('hub-owned-first'));
    if(mode==='guard'){
        ch.write('not-a-fixture-command\r');
        await until(()=>{try{p.events();return false;}catch{return true;}});
        a.throws(()=>p.events(),/unexpected peer activity/);return;
    }
    if(mode==='control'){ch.write(second+'\r');await until(()=>out.includes('hub-owned-second'));}
    const closed=once(ch,'close',{signal:AbortSignal.timeout(2000)});
    ch.close();await closed;
    await until(()=>p.events().at(-1)?.name==='closed');
    a.deepEqual(p.events().map(e=>e.name),
        mode==='control'?['opened','first-ack','second-ack','closed']:['opened','first-ack','closed']);
    if(mode==='cancel')a.ok(!out.includes('hub-owned-second'));
}
test('actual loopback SSH shares a ledger for two split/delimited sends and owned close',t=>run(t,'control'));
test('actual loopback SSH records only one send when the client closes after the first',t=>run(t,'cancel'));
test('unknown command fails the peer with no shell execution',t=>run(t,'guard'));
test('native arrival shape handles pinned discovery, rejects exec, and excludes ordinary terminal from ledger',async t=>{
    const p=await openPeer(dep,{nativeUi:true});
    const probe=new dep.Client(), c=new dep.Client();
    probe.on('error',()=>{});
    c.on('error',()=>{});
    t.after(async()=>{probe.end();c.end();await p.close();});
    let pinned=false;
    const probeClosed=once(probe,'close',{signal:AbortSignal.timeout(3000)}).catch(e=>{if(!pinned)throw e;});
    probe.connect({host:'127.0.0.1',port:p.port,username:p.account,readyTimeout:2000,hostVerifier:key=>{
        pinned=key.equals(p.publicKey);
        return false; // stop at key exchange, before authentication
    }});
    await probeClosed;
    a.equal(pinned,true);
    const ready=once(c,'ready',{signal:AbortSignal.timeout(3000)});
    c.connect({host:'127.0.0.1',port:p.port,username:p.account,password:p.password,hostVerifier:key=>key.equals(p.publicKey),readyTimeout:2000});
    await ready;
    const shell=()=>new Promise((resolve,reject)=>c.shell({term:'xterm'},(e,s)=>e?reject(e):resolve(s)));
    const terminal=await shell();terminal.resume();
    await new Promise(resolve=>c.exec('not-executed',err=>{a.ok(err);resolve();}));
    await until(()=>p.readyForArm);
    a.deepEqual(p.events(),[]);
    p.arm();
    const task=await shell();let out='';
    task.on('data',x=>{out+=x;});
    task.write(first+'\r');
    await until(()=>out.includes('hub-owned-first'));
    const closed=once(task,'close',{signal:AbortSignal.timeout(2000)});
    task.close();await closed;
    await until(()=>p.events().at(-1)?.name==='closed');
    a.deepEqual(p.events().map(e=>e.name),['opened','first-ack','closed']);
    a.equal(terminal.destroyed,false);
});
