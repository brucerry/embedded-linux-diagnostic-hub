import a from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {openOwnedRearmPeer,newCommand} from './owned-rearm';
import {SshSession} from './backend/ssh/session';
import {NativeCaptureStore} from './electron/capture-store';
import {SshStreamClient} from './src/features/automation/capture/ssh-stream-client';
import {captureToRepository} from './shared/automation-capture';
test('production stream and native store, persistent authenticated fixture', async()=>{
    const dir=await fs.mkdtemp(path.join(os.tmpdir(),'hub-persistent-fixture-'));
    const peer=await openOwnedRearmPeer(), ssh=new SshSession();
    const store=await NativeCaptureStore.open(dir,{profileOwned:true});
    const stream=new SshStreamClient(input=>ssh.automationStream(input),'local-client');
    try{
        const {host,port,fingerprint}=peer.descriptor;
        await ssh.connect({host,port,username:'engineer',password:'device-test-password',auth:'password'},key=>Promise.resolve(key===fingerprint));
        const token=ssh.automationConnection;
        await peer.verifyPersistent(0,false);
        for(let i=1;i<=3;i++){
            const id='capture-fixture-run-'+i;
            const capture=await captureToRepository(store,
                {transport:'ssh',receiveTimeSource:'local-client',runId:id,stepId:'one',command:newCommand,name:'Owned',
                 startedAt:new Date().toISOString(),execution:{mode:'independent-script',intent:'script',timeoutMs:10000}},
                new AbortController().signal,(sink,signal)=>stream.execute({id,connection:token,command:newCommand,timeoutMs:10000},sink,signal));
            a.equal(capture.completion,'exit');
            a.equal(capture.stored.committedBytes,96);
            a.equal(ssh.automationConnection,token);
            await stream.finalize();
            await peer.verifyPersistent(i,false);
        }
        ssh.disconnect();await ssh.joinAutomationCleanup();
        await peer.verifyPersistent(3,true);
    }finally{ssh.disconnect();await ssh.joinAutomationCleanup();await store.close();await peer.close();await fs.rm(dir,{recursive:true,force:true});}
});
