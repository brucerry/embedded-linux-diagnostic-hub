import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { startGatewayPublicSessionRssDiagnostic } from '../../scripts/lib/diagnostic-gateway-runtime.mjs';
import { createGatewayDirectRssProbe } from './gateway-direct-rss.mjs';
import { assertShippingGatewaySshFixture } from './shipping-gateway-ssh.ts';

const retained = new Set<object>();

/** Requires canonical installation observer and native admitted SSH fixture. Never owns
 * or concludes worker/namespace retirement. Only physical custodian may prove that. */
export async function observeGatewayStockPublicSession(
    inputs: { installRoot: string; nodePath: string; sourceCommit: string; archiveSHA256: string },
    ports: any,
    fixture: any,
) {
    assertShippingGatewaySshFixture(fixture);
    const { installRoot, nodePath } = inputs;
    const rss = createGatewayDirectRssProbe(inputs);
    const lease = { fixture, runtime: null as any, closeSubmitted: false };
    retained.add(lease);
    try {
        await fixture.start();
        const attemptId = randomBytes(16).toString('hex');
        lease.runtime = startGatewayPublicSessionRssDiagnostic(
            { root: installRoot, nodePath, version: '0.6.0', port: 58731,
              token: randomBytes(32).toString('hex') },
            ports, fixture.sessionInput(attemptId), rss.probe,
        );
        const runtime = await Promise.race([lease.runtime.result, fixture.failure]);
        await lease.runtime.closed;
        const ownership = ports.observer.snapshot();
        assert.equal(ownership.pendingIO + ownership.descriptors + ownership.listenersHeld, 0);
        lease.closeSubmitted = true;
        await fixture.close();
        await fixture.closed;
        const receipt = rss.complete(runtime, fixture.verifyComplete());
        retained.delete(lease); // Only known resources retired; not the SSH namespace/worker.
        return receipt;
    } catch (error) {
        if (lease.runtime && !lease.closeSubmitted) {
            await lease.runtime.closed; // Unacknowledged lifetime stays held; never force or retry.
            lease.closeSubmitted = true;
            await fixture.close();
            await fixture.closed;
        }
        throw error;
    }
}
