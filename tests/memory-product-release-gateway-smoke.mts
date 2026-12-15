import assert from 'node:assert/strict';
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
try {
    assert.equal(new URL(gateway.descriptor.url).hostname,'127.0.0.1');
    const receipt=await gateway.snapshotOwners();
    assert.equal(receipt.streams.binding.production,'1eacd58f9ac005b3ea4e6979acaca70b5dba3cda');
    assert.equal(receipt.streams.binding.protocol,3);
    assert.equal(receipt.streams.binding.realm,'gateway');
    assert.equal(receipt.streams.sessions,0);
    assertHostStreamsRetired(receipt.streams,sourceProfile);
} finally {
    await gateway.close();
    await gateway.assertExited();
}
console.log(JSON.stringify({result:'real-isolated-gateway-idle-snapshot-and-owned-exit',phases:phases.size,scope:'no connected SSH device, no soak'}));
