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
test('production stream retires precisely while one manual terminal stays warm', async()=>{
    const dir=await fs.mkdtemp(path.join(os.tmpdir(),'hub-persistent-fixture-'));
    const peer=await openOwnedRearmPeer(), ssh=new SshSession();
    const store=await NativeCaptureStore.open(dir,{profileOwned:true});
    const stream=new SshStreamClient(input=>ssh.automationStream(input),'local-client');
    try{
        const {host,port,fingerprint}=peer.descriptor;
        await ssh.connect({host,port,username:'engineer',password:'device-test-password',auth:'password'},key=>Promise.resolve(key===fingerprint));
        const token=ssh.automationConnection;
        await ssh.openTerminal({id:'warm-fixture-terminal-1',cols:80,rows:24},e=>{
            if(e.type==='data')ssh.getTerminal(e.id).acknowledge(e.sequence);
        });
        await peer.verifyPersistent(0,false,true);
        a.equal(peer.persistentPeerPhase(0,false),'peer-channel-shell');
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
            await peer.verifyPersistent(i,false,true);
            a.equal(peer.persistentPeerPhase(i,false),'peer-channel-shell');
        }
        ssh.disconnect();await ssh.joinAutomationCleanup();
        await peer.verifyPersistent(3,true,true);
    }finally{ssh.disconnect();await ssh.joinAutomationCleanup();await store.close();await peer.close();await fs.rm(dir,{recursive:true,force:true});}
});

test('viewer peer holds exactly one native exec, then releases the original capture', async()=>{
    const dir=await fs.mkdtemp(path.join(os.tmpdir(),'hub-viewer-fixture-'));
    const peer=await openOwnedRearmPeer(), ssh=new SshSession();
    const store=await NativeCaptureStore.open(dir,{profileOwned:true});
    const stream=new SshStreamClient(input=>ssh.automationStream(input),'local-client');
    try{
        const {host,port,fingerprint}=peer.descriptor;
        await ssh.connect({host,port,username:'engineer',password:'device-test-password',auth:'password'},key=>Promise.resolve(key===fingerprint));
        const token=ssh.automationConnection, id='capture-fixture-viewer';
        peer.armViewer();
        const pending=captureToRepository(store,
            {transport:'ssh',receiveTimeSource:'local-client',runId:id,stepId:'one',command:newCommand,name:'Owned',
             startedAt:new Date().toISOString(),execution:{mode:'independent-script',intent:'script',timeoutMs:10000}},
            new AbortController().signal,(sink,signal)=>stream.execute({id,connection:token,command:newCommand,timeoutMs:10000},sink,signal));
        void pending.catch(()=>{});
        const channel=await peer.verifyViewerHeld();
        a.equal(await peer.verifyViewerHeld(),channel);
        const page=await store.page();
        a.equal(page.next,null);a.equal(page.records.length,1);
        const record=page.records[0];
        a.equal(record.header.command,newCommand);a.equal(record.state,'active');
        a.equal(record.committedBytes,0);a.equal(record.committedFrames,0);
        a.equal(record.observations,0);a.equal(record.pendingObservation,null);
        a.equal(record.observedBytes,null);a.equal(record.finalizedAt,null);
        // Reproduce the original controller assertion on a real native held record.
        a.throws(()=>a.equal(record.observedBytes,0),{code:'ERR_ASSERTION'});
        await peer.releaseViewer();
        const capture=await pending;
        a.equal(capture.completion,'exit');a.equal(capture.stored.committedBytes,96);
        await stream.finalize();
        await peer.verifyPersistent(1,false);
        ssh.disconnect();await ssh.joinAutomationCleanup();
        await peer.verifyPersistent(1,true);
    }finally{ssh.disconnect();await ssh.joinAutomationCleanup();await store.close();await peer.close();await fs.rm(dir,{recursive:true,force:true});}
});
