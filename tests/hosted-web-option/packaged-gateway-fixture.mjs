import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {setTimeout as pause} from 'node:timers/promises';
import path from 'node:path';
import ssh2 from 'ssh2';

export async function eventually(fn, ms=4200) {
    const end=Date.now()+ms;
    while(Date.now()<end){if(await fn())return;await pause(40);}
    throw Error('fixture observation did not settle');
}
const listen=s=>new Promise((ok,bad)=>{s.once('error',bad);s.listen(0,'127.0.0.1',ok);});
const close=s=>new Promise((ok,bad)=>s.close(e=>e?bad(e):ok()));

export async function packedGateway(directory,origin){
    const token=randomBytes(24).toString('hex'), password=randomBytes(16).toString('hex');
    const key=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs1',format:'pem'});
    const parsed=ssh2.utils.parseKey(key);
    assert.ok(parsed && !(parsed instanceof Error) && !Array.isArray(parsed));
    const pinned='SHA256:'+createHash('sha256').update(parsed.getPublicSSH()).digest('base64').replace(/=+$/,'');
    const clients=new Set(),ready=new Set();
    let auths=0,clockReads=0,child;
    const ssh=new ssh2.Server({hostKeys:[key]},c=>{
        clients.add(c);c.on('error',()=>{});c.once('close',()=>{clients.delete(c);ready.delete(c);});
        c.on('authentication',a=>{
            if(a.method==='password' && a.username==='fixture' && a.password===password){auths++;a.accept();}
            else a.reject();
        });
        c.once('ready',()=>{
            ready.add(c);
            c.on('session',accept=>accept().on('exec',(ok,bad,info)=>{
                // A fixed synthetic read response; no received command is ever executed.
                if(typeof info.command!=='string'||!info.command.includes('__DIAGNOSTIC_HUB_CLOCK_V1__')){bad();return;}
                clockReads++;
                const ch=ok();ch.write('__DIAGNOSTIC_HUB_CLOCK_V1__\n1791534942|2026-10-09|16:35:42|+0800|CST\nboot=11111111-1111-4111-8111-111111111111\nuptime=100.50 90.25\n__END_DIAGNOSTIC_HUB_CLOCK_V1__\n');ch.exit(0);ch.end();
            }));
        });
    });
    async function stop(){
        try{
            if(child&&child.exitCode===null&&child.signalCode===null){
                const retired=once(child,'exit');child.kill('SIGTERM');
                const result=await Promise.race([retired,pause(3500,null,{ref:false})]);
                if(result===null){child.kill('SIGKILL');await retired.catch(()=>{});throw Error('gateway failed normal exit');}
                assert.deepEqual(result,[0,null]);
            }else if(child)assert.equal(child.exitCode,0);
        }finally{
            for(const c of clients)c.end();
            if(ssh.address()!==null)await close(ssh);
            assert.equal(ssh.address(),null);
        }
    }
    try{
        await listen(ssh);
        const peerPort=ssh.address().port;
        const portServer=createServer();await listen(portServer);const port=portServer.address().port;await close(portServer);
        child=spawn(process.execPath,[path.join(directory,'dist-gateway/main.cjs')],{
            cwd:directory,stdio:'ignore',env:{PATH:process.env.PATH,HUB_GATEWAY_TOKEN:token,
            HUB_ALLOWED_ORIGINS:origin,HUB_GATEWAY_HOST:'127.0.0.1',HUB_GATEWAY_PORT:String(port),
            HUB_TARGETS_JSON:JSON.stringify([{host:'127.0.0.1',port:peerPort,fingerprint:pinned}])}
        });
        const request=(ep,opts)=>fetch('http://127.0.0.1:'+port+ep,{redirect:'error',signal:AbortSignal.timeout(5000),...opts});
        async function health(){
            const r=await request('/api/health',{headers:{Origin:origin,Authorization:'Bearer '+token}});
            assert.equal(r.status,200);return r.json();
        }
        await eventually(async()=>{try{return (await health()).version==='0.6.0';}catch{return false;}});
        return {token,password,pinned,peerPort,port,request,health,stop,counts:()=>({auths,active:ready.size,clockReads})};
    }catch(e){await stop();throw e;}
}
