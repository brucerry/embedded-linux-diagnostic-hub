import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { startGatewayPublicSessionRssDiagnostic } from '../../scripts/lib/diagnostic-gateway-runtime.mjs';
import { createGatewayDirectRssProbe } from './gateway-direct-rss.mjs';
import { startGatewayTerminalStreamOwner } from './gateway-terminal-stream-owner.mjs';
import { assertShippingGatewaySshFixture } from './shipping-gateway-ssh.ts';

const retained = new Set<object>();

/** Requires canonical installation observer and native admitted SSH fixture. Never owns
 * or concludes worker/namespace retirement. Only physical custodian may prove that. */
export async function observeGatewayStockPublicSession(
    inputs: { installRoot: string; nodePath: string; sourceCommit: string; archiveSHA256: string },
    ports: any,
    fixture: any,
    mark: (phase: string) => void,
) {
    assertShippingGatewaySshFixture(fixture);
    const { installRoot, nodePath } = inputs;
    const rss = createGatewayDirectRssProbe(inputs);
    const lease = { fixture, runtime: null as any, closeSubmitted: false };
    retained.add(lease);
    try {
        mark('fixture-bind');
        await fixture.start();
        mark('stock-runtime');
        const attemptId = randomBytes(16).toString('hex');
        lease.runtime = startGatewayPublicSessionRssDiagnostic(
            {
                root: installRoot,
                nodePath,
                version: '0.6.0',
                port: 58731,
                token: randomBytes(32).toString('hex'),
            },
            ports,
            fixture.sessionInput(attemptId),
            async (phase: string, child: any) => {
                mark(phase);
                await rss.probe(phase, child);
            },
            true,
            (scope: any) => {
                const stream = startGatewayTerminalStreamOwner({
                    ...scope,
                    request: ports.request,
                    id: randomBytes(16).toString('hex'),
                    observe: mark,
                });
                return {
                    ...stream,
                    authorizeDisconnect() {
                        stream.authorizeDisconnect();
                        fixture.authorizeTerminalDisconnect();
                    },
                };
            },
        );
        const runtime = await Promise.race([lease.runtime.result, fixture.failure]);
        mark('runtime-join');
        await lease.runtime.closed;
        const ownership = ports.observer.snapshot();
        assert.equal(ownership.pendingIO + ownership.descriptors + ownership.listenersHeld, 0);
        mark('fixture-close');
        lease.closeSubmitted = true;
        await fixture.close();
        await fixture.closed;
        mark('fixture-verify');
        const peer = fixture.verifyComplete();
        assert.equal(peer.counts.execs, 42);
        assert.equal(peer.counts.sessions, 43);
        assert.equal(peer.terminalPtyRequests, 1);
        assert.equal(peer.terminalShells, 1);
        assert.equal(peer.terminalRetired, true);
        assert.equal(runtime.receipt.publicSession.actualConcurrentClockUnsupported, true);
        const receipt = {
            ...rss.complete(runtime, peer),
            actualConcurrentClockUnsupported: true,
            peerExecs: 42,
            terminalProof: runtime.receipt.publicSession.terminalProof,
            terminalPtyRequests: peer.terminalPtyRequests,
            terminalShells: peer.terminalShells,
            terminalRetired: peer.terminalRetired,
        };
        retained.delete(lease); // Only known resources retired; not the SSH namespace/worker.
        return receipt;
    } catch (error) {
        if (lease.runtime && !lease.closeSubmitted) {
            mark('failed-normal-joins');
            lease.closeSubmitted = true;
            // Begin the owned fixture's existing normal close before joining the
            // stock CLI; an in-flight SSH request otherwise holds that join.
            void fixture.close();
            await Promise.all([lease.runtime.closed, fixture.closed]);
        }
        throw error;
    }
}
