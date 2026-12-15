import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { GatewayClient } from '../src/services/GatewayClient';
import { createProductGateway } from './fixtures/memory-product-gateway';
import { assertHostStreamsRetired } from './fixtures/memory-product-host-ownership';

const sourceProfile='release-1eacd58';
const signal=AbortSignal.timeout(30_000);
const phases=new Set<string>();
const gateway=await createProductGateway({
    origin:'http://127.0.0.1:9',profile:'release-gateway-isolated-smoke',gcMode:'normal',sourceProfile,signal,
    workDeadlineMs:Number(process.hrtime.bigint()/1000000n)+25_000,
    emit:async (name)=>{phases.add(name);},
});
Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true });
Object.defineProperty(globalThis, 'location', { value: new URL('http://127.0.0.1:9'), configurable: true });
const { url, token, options } = gateway.descriptor;
const realFetch = globalThis.fetch;
const gatewayOrigin = new URL(url).origin;
globalThis.fetch = (input, init) => {
    assert.equal(typeof input, 'string');
    assert.equal(new URL(String(input)).origin, gatewayOrigin);
    const headers = new Headers(init?.headers);
    headers.set('Origin', 'http://127.0.0.1:9');
    return realFetch(input, { ...init, headers });
};
const client = new GatewayClient({ url, token });
try {
    assert.equal(new URL(gateway.descriptor.url).hostname,'127.0.0.1');
    const receipt=await gateway.snapshotOwners();
    assert.equal(receipt.streams.binding.production,'1eacd58f9ac005b3ea4e6979acaca70b5dba3cda');
    assert.equal(receipt.streams.binding.protocol,3);
    assert.equal(receipt.streams.binding.realm,'gateway');
    assert.equal(receipt.streams.sessions,0);
    assertHostStreamsRetired(receipt.streams,sourceProfile);
    assert.equal(options.host, '127.0.0.1');
    assert.ok(options.expectedFingerprint);
    await client.connect(options, '1'.repeat(32));
    const active = await gateway.snapshotOwners();
    assert.equal(active.product.sessions, 1);
    assert.equal(active.streams.sessions, 1);
    await client.disconnect();
    let clean = await gateway.snapshotOwners();
    for (let i = 0; clean.streams.sessions !== 0 && i < 30; i++) {
        await delay(50, undefined, { signal });
        clean = await gateway.snapshotOwners();
    }
    assert.equal(clean.product.sessions, 0);
    assert.equal(clean.product.retiringSessions, 0);
    assert.equal(clean.streams.sessions, 0);
    assertHostStreamsRetired(clean.streams,sourceProfile);
} finally {
    globalThis.fetch = realFetch;
    await gateway.close();
    await gateway.assertExited();
}
console.log(JSON.stringify({result:'real-isolated-gateway-loopback-session-and-owned-exit',phases:phases.size,scope:'one synthetic loopback SSH session, no application or soak'}));
