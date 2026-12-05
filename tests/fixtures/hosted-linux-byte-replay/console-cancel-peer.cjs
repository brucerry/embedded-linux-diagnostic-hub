'use strict';
const a=require('node:assert/strict');
const {randomBytes,generateKeyPairSync,timingSafeEqual,createHash}=require('node:crypto');
const {once}=require('node:events');
const {setTimeout: sleep}=require('node:timers/promises');
const first="printf 'hub-owned-first'";
const second="printf 'hub-owned-second'";
const prompt='hub-fixture:/# ';
async function openPeer(ssh2, {nativeUi=false}={}) {
    const key=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs1',format:'pem'},
        publicKeyEncoding:{type:'spki',format:'pem'}});
    // ssh2 accepts the fresh PKCS#1 RSA identity generated here; the test
    // creates this host identity afresh. Only the derived public pin leaves this peer.
    const parsed=ssh2.utils.parseKey(key.privateKey);
    if(parsed instanceof Error) throw Error('Disposable host identity format unavailable');
    const password=randomBytes(24).toString('hex');
    const account='hub-fixture';
    const epoch=process.hrtime.bigint();
    const now=()=>Number((process.hrtime.bigint()-epoch)/1000000n);
    const ledger=[], clients=new Set();
    let connections=0, authenticated=false, failure=null, closing=false, received=0, shellUsed=false;
    let armed=!nativeUi, sessions=0, passiveShells=0, refusedExecs=0;
    const stop=()=>{failure??='unexpected peer activity'; for(const c of clients)c.end();};
    const note=name=>{if(ledger.length>=4)return stop();ledger.push(Object.freeze({name,ms:now()}));};
    const server=new ssh2.Server({hostKeys:[key.privateKey]}, (c,info)=>{
        clients.add(c);
        let owned=false;
        c.on('error',()=>{if(!closing&&owned)stop();});
        c.once('close',()=>clients.delete(c));
        if(++connections>(nativeUi?2:1)||info.ip!=='127.0.0.1'){stop();return;}
        c.on('authentication',ctx=>{
            const supplied=Buffer.from(ctx.method==='password'?ctx.password:'','utf8');
            const expected=Buffer.from(password);
            if(!authenticated&&ctx.username===account&&supplied.length===expected.length&&timingSafeEqual(supplied,expected)){
                authenticated=true; owned=true; ctx.accept();
            }
            else ctx.reject(['password']);
        });
        c.on('ready',()=>{
            c.on('tcpip',(_accept,reject)=>{reject?.();stop();});
            c.on('request',(_accept,reject)=>{reject?.();stop();});
            c.on('session',(accept,reject)=>{
                if(++sessions>(nativeUi?64:1)){reject?.();stop();return;}
                const session=accept();
                session.on('pty',(accept)=>accept?.());
                session.on('exec',(_accept,reject)=>{reject?.();if(!nativeUi||++refusedExecs>60)stop();});
                session.on('subsystem',(_accept,reject)=>{reject?.();stop();});
                session.on('shell',(accept,reject)=>{
                    if(!armed){
                        if(++passiveShells!==1){reject?.();stop();return;}
                        const passive=accept();
                        passive.write(prompt);
                        passive.on('data',stop);
                        passive.on('error',stop);
                        passive.once('end',()=>passive.close());
                        return;
                    }
                    if(shellUsed){reject?.();stop();return;}
                    shellUsed=true;
                    const ch=accept();
                    note('opened');
                    ch.write(prompt);
                    let line='', initialEmpty=0, ordinal=0, wasCR=false;
                    const send=(label,text)=>{note(label);ch.write(text+'\r\n'+prompt);};
                    ch.on('data',bytes=>{
                        received+=bytes.length;
                        if(received>256){stop();return;}
                        for(const n of bytes){
                            if(n===13||n===10){
                                if(n===10&&wasCR){wasCR=false;continue;}
                                wasCR=n===13;
                                const cmd=line; line='';
                                if(!cmd&&ordinal===0&&++initialEmpty<=3){ch.write('\r\n'+prompt);continue;}
                                if(cmd===first&&ordinal===0){ordinal++;send('first-ack','hub-owned-first');continue;}
                                if(cmd===second&&ordinal===1){ordinal++;send('second-ack','hub-owned-second');continue;}
                                stop();return;
                            }
                            wasCR=false;
                            if(n<32||n>126||line.length>=64){stop();return;}
                            line+=String.fromCharCode(n);
                        }
                    });
                    ch.on('error',stop);
                    ch.once('close',()=>{if(line)stop();note('closed');});
                    ch.once('end',()=>ch.close());
                });
            });
        });
    });
    server.on('error',()=>{if(!closing)stop();});
    const listening=once(server,'listening',{signal:AbortSignal.timeout(2000)});
    server.listen(0,'127.0.0.1');
    await listening;
    a.equal(server.address().address,'127.0.0.1');
    return {account,password,port:server.address().port,publicKey:parsed.getPublicSSH(),
        fingerprint:'SHA256:'+createHash('sha256').update(parsed.getPublicSSH()).digest('base64').replace(/=+$/,''),now,
        get readyForArm(){return nativeUi&&connections===2&&authenticated&&passiveShells===1&&!armed&&failure===null;},
        arm(){a.ok(this.readyForArm);armed=true;},
        events(){a.equal(failure,null);return [...ledger];},
        async sleepUntil(t){a.ok(Number.isSafeInteger(t)&&t-now()<=12000);while(now()<t)await sleep(Math.min(100,t-now()));},
        async close(){closing=true;for(const c of clients)c.end();await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('Mock peer did not retire')),2000);server.close(err=>{clearTimeout(timeout);if(err)reject(err);else resolve();});});}
    };
}
module.exports={openPeer,first,second,prompt};
