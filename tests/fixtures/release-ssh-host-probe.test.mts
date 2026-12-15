import test from 'node:test';
import assert from 'node:assert/strict';
import {SshStreamHost} from '../../backend/ssh/stream-host';
import {observeReleaseSshHost as observe} from './memory-product-release-ssh-host';

test('actual host shutdown cannot certify retirement while a producer remains', async () => {
    let release!: () => void;
    const held = new Promise<void>(r => {release=r;});
    const host = new SshStreamHost(async () => {await held;}, () => {});
    const query = {protocol:1, action:'capabilities'};
    const {epoch} = await host.dispatch(query) as {epoch:string};
    const id = 'synthetic-command-01', connection = 'synthetic-connection-01';
    const {capability} = await host.dispatch({protocol:1, action:'start', epoch,
        request:{id,connection,command:'fixture',timeoutMs:1000}}) as {capability:string};
    const reading = assert.rejects(host.dispatch({protocol:1,action:'read',id,connection,capability}), /connection changed/);
    assert.equal(observe(host).reader,1);
    host.transportLost('unrelated-session');
    assert.equal(observe(host).details.transportLossPending,false);
    host.transportLost(connection);
    assert.equal(observe(host).details.transportLossPending,true);
    assert.equal(observe(host).cleanup,1);
    let joined=false;
    const stopping = host.shutdown().then(()=>{joined=true;});
    await reading;
    const pending=observe(host);
    assert.equal(pending.details.currentStates,0);
    assert.equal(pending.details.retiringStates,1);
    assert.equal(pending.details.producers,1);
    assert.equal(pending.reader,0);
    assert.equal(pending.details.transportLossPending,false);
    assert(pending.cleanup>0);
    assert.equal(joined,false);
    release();
    await stopping;
    await new Promise(resolve=>setImmediate(resolve));
    const done=observe(host);
    assert.equal(done.producer,0);
    assert.equal(done.cleanup,0);
    assert.equal(done.details.shutdownWaiters,0);
    assert.equal(joined,true);
    Object.defineProperty(host,'ownershipSnapshot',{value:{...host.ownershipSnapshot, readers:1}});
    assert.throws(()=>observe(host), /reader/);
});

import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import { instrumentProductSource } from './memory-product-instrument';
test('candidate SSH host probe binds exact source without admitting other bytes', () => {
    const file='backend/ssh/stream-host.ts';
    const source=readFileSync(new URL('../../'+file,import.meta.url),'utf8');
    const result=instrumentProductSource(source,'/'+file,'release-1eacd58')!;
    assert.match(result.code,/__trackProduct\('ssh-stream-host', this, 'release-1eacd58'\)/);
    assert.doesNotThrow(()=>transformSync(result.code,{loader:'ts'}));
    assert.throws(()=>instrumentProductSource(source+'\n','/'+file,'release-1eacd58'),/preimage/);
    assert.throws(()=>instrumentProductSource(source,'/'+file,'current-e9bb9bc'),/preimage/);
});
