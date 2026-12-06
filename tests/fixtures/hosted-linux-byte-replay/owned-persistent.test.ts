import a from 'node:assert/strict';
import test from 'node:test';
import {once} from 'node:events';
import {Client} from 'ssh2';
import {openOwnedRearmPeer,newCommand} from './owned-rearm';
test('one owned session supports three completed fixed native fixture channels', async()=>{
    const target=await openOwnedRearmPeer();
    const client=new Client();
    try{
        client.connect({...target.descriptor,username:'engineer',password:'device-test-password',readyTimeout:3000});
        await once(client,'ready');
        await target.verifyPersistent(0,false);
        for(let i=1;i<=3;i++){
            const result=await new Promise<{stdout:number;stderr:number;code:number}>((resolve,reject)=>client.exec(newCommand,(err,ch)=>{
                if(err){reject(err);return;}
                let stdout=0,stderr=0;
                ch.on('data',x=>{stdout+=x.length;});
                ch.stderr.on('data',x=>{stderr+=x.length;});
                ch.on('error',reject);
                ch.on('close',(code:number)=>resolve({stdout,stderr,code}));
            }));
            a.deepEqual(result,{stdout:64,stderr:32,code:0});
            await target.verifyPersistent(i,false);
        }
        const closed=once(client,'close');client.end();await closed;
        await target.verifyPersistent(3,true);
    }finally{await target.close();}
});
