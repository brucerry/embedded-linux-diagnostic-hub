import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import {CAPTURE_STORAGE} from '../../shared/capture-store';
import {SshStreamClient} from '../../src/features/automation/capture/ssh-stream-client';
import {instrumentProductSource} from './memory-product-instrument';
import {sshClientCustody as observe} from './memory-product-ownership';
const path = 'src/features/automation/capture/ssh-stream-client.ts';
const source = readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const request = {id:'synthetic-command', connection:'synthetic-connection',command:'fixture',timeoutMs:1000};
const sink = { async append(){}, async flush(){}, rejectObservation(){} };
const caps = {protocol:1,independentStream:1,receiveTimeSource:'local-client',frameBytes:CAPTURE_STORAGE.frameBytes,backlogBytes:CAPTURE_STORAGE.backlogBytes,epoch:'a'.repeat(32)};
test('changed SSH client is pinned; other profiles and modified bytes fail closed', () => {
    const probe=instrumentProductSource(source,'/'+path,'release-1eacd58')!;
    assert.match(probe.code,/__trackProduct\('ssh-stream-client', this\)/);
    assert.doesNotThrow(()=>transformSync(probe.code,{loader:'ts'}));
    assert.throws(()=>instrumentProductSource(source+'\n','/'+path,'release-1eacd58'),/preimage/);
    assert.throws(()=>instrumentProductSource(source,'/'+path,'current-e9bb9bc'),/preimage/);
});
test('actual SSH client retains ownership until cleanup is acknowledged', async () => {
    let allow=false;
    let releaseRead!: () => void;
    const blocked = new Promise<void>(resolve => {releaseRead=resolve;});
    let entered!: () => void;
    const reading = new Promise<void>(resolve => {entered=resolve;});
    const client=new SshStreamClient(async r=>{
        if(r.action==='capabilities')return caps;
        if(r.action==='start')return {protocol:1,capability:'b'.repeat(64)};
        if(r.action==='read'){entered(); await blocked; throw Error('Synthetic read failure');}
        if(r.action==='cancel')return {ok:true};
        if(r.action==='finalize')return {ok:allow};
        throw Error('Unexpected synthetic action');
    },'local-client');
    const running=client.execute(request,sink,new AbortController().signal);
    void running.catch(()=>{});
    await reading;
    assert.equal(observe(client).producer,1);
    assert.equal(observe(client).details.capabilityHeld,true);
    releaseRead();
    await assert.rejects(running,/Synthetic read failure/);
    await assert.rejects(client.finalize(),/not acknowledged/);
    assert.equal(observe(client).producer,1);
    allow=true;
    await client.finalize();
    assert.equal(observe(client).producer,0);
    assert.equal(observe(client).cleanup,0);
});
test('actual SSH client cannot clear or replay an uncertain start', async () => {
    let starts=0;
    const client=new SshStreamClient(async r=>{
        if(r.action==='capabilities')return caps;
        if(r.action==='start'){starts++; throw Error('Synthetic lost start reply');}
        throw Error('Unexpected synthetic action');
    },'local-client');
    await assert.rejects(client.execute(request,sink,new AbortController().signal),/lost start reply/);
    assert.equal(observe(client).cleanup,1);
    await assert.rejects(client.finalize(),/retirement is unconfirmed/);
    await assert.rejects(client.execute(request,sink,new AbortController().signal),/Finalize the previous/);
    assert.equal(starts,1);
    assert.equal(observe(client).cleanup,1);
});
