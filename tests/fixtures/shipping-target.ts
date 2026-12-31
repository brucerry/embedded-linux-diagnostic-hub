import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createProductTarget, type ProductTargetControl } from './memory-product-gateway-target';
import type { ProductGateway } from './memory-product-gateway';

/** The synthetic SSH service shares the measured controller process. All clients are
 * application connections to our per-run loopback listener. No external endpoints. */
export async function shippingTarget() {
    const clients: Parameters<typeof createProductTarget>[0]['clients'] = new Set();
    const channels: Parameters<typeof createProductTarget>[0]['channels'] = new Set();
    const pumps = new Set<Promise<void>>();
    const target = await createProductTarget({ clients, channels, pumps });
    const { host, port, fingerprint } = target.descriptor;
    const options: ProductGateway['descriptor']['options'] = {
        host,
        port,
        expectedFingerprint: fingerprint,
        auth: 'password',
        username: 'engineer',
        password: 'device-test-password',
    };
    const quiescent = () => {
        const result = target.snapshot();
        assert.ok(
            Object.values(result.owners).every((v) => v === 0),
            'Synthetic target has active owners ' + JSON.stringify(result.owners),
        );
        assert.equal(result.totals.openedChannels, result.totals.closedChannels);
        assert.equal(result.services.holdOpen, false);
        assert.equal(result.services.inputPaused, false);
        return { owners: result.owners, totals: result.totals, cache: result.cache };
    };
    return {
        options,
        pinned: fingerprint,
        snapshot: target.snapshot,
        control: async (input: ProductTargetControl) => target.control(input),
        connectedSessions: () => clients.size,
        quiescent,
        async close() {
            target.beforeStop();
            const closed = once(target.server, 'close', { signal: AbortSignal.timeout(8000) });
            target.server.close();
            for (const c of clients) c.end();
            await closed;
            await Promise.all([...pumps]);
            for (let round = 0; round < 100 && (clients.size || channels.size); round++)
                await new Promise((resolve) => setTimeout(resolve, 20));
            return quiescent();
        },
    };
}
