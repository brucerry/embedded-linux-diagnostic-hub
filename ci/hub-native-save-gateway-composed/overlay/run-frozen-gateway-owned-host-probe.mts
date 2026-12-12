import assert from 'node:assert/strict';
import { createProductGateway } from './memory-product-gateway';
import { frozenGatewaySourceDiagnostic } from './memory-product-frozen-gateway-observer';
import { assertHostStreamsRetired } from './memory-product-host-ownership';
const g = await createProductGateway({
    origin: 'http://127.0.0.1:40111', profile: 'private-frozen-gateway-smoke',
    gcMode: 'normal', observerSource: frozenGatewaySourceDiagnostic, emit: async () => {},
});
try {
    assert.equal(new URL(g.descriptor.url).hostname, '127.0.0.1');
    const before = await g.snapshotOwners();
    assert.equal(before.streams.sessions, 0);
    assertHostStreamsRetired(before.streams, frozenGatewaySourceDiagnostic);
} finally {
    await g.close();
}
await g.assertExited();
console.log('Frozen source verified on owned child; loopback idle ownership and process retirement verified.');
