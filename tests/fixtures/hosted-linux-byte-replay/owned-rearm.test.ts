import a from 'node:assert/strict';
import test from 'node:test';
import {once} from 'node:events';
import {Client} from 'ssh2';
import {openOwnedRearmPeer,oldCommand,newCommand} from './owned-rearm';
test('existing fixture releases lost SSH ownership and accepts one new fixed command', async()=>{
    const peer=await openOwnedRearmPeer();
    async function connect(){
        const c=new Client();
        c.connect({...peer.descriptor,username:'engineer',password:'device-test-password',readyTimeout:3000});
        await once(c,'ready');return c;
    }
    try{
        const old=await connect();
        const gone=once(old,'close');
        await new Promise<void>((resolve,reject)=>{old.exec(oldCommand,(e)=>e?reject(e):resolve())});
        await peer.dropStalledCommand();await gone;
        const next=await connect();
        const [stdout,stderr,code]=await new Promise<[Buffer,Buffer,number]>((resolve,reject)=>{
            next.exec(newCommand,(e,ch)=>{if(e)return reject(e);
                const out:Buffer[]=[],err:Buffer[]=[];
                ch.on('data',x=>out.push(x));ch.stderr.on('data',x=>err.push(x));
                ch.on('error',reject);
                ch.on('close',(code:number)=>resolve([Buffer.concat(out),Buffer.concat(err),code]));
            });
        });
        a.deepEqual(stdout,Buffer.alloc(64,65));a.deepEqual(stderr,Buffer.alloc(32,66));a.equal(code,0);
        const closed=once(next,'close');next.end();await closed;
        a.deepEqual(await peer.evidence(),{originalExecutions:1,recoveredExecutions:1,recoveredBytes:96,retired:true});
    }finally{await peer.close()}
});
