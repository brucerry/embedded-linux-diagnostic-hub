import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import type { ProductTargetSnapshot } from './memory-product-gateway-target';

const ownerNames = ['clients', 'channels', 'pumps', 'pendingOpen', 'pendingWriteCallbacks', 'delays', 'outputGates'] as const;

/** The peer must stay up long enough to independently witness client retirement. */
export async function witnessNativePeerRetirement(
    snapshot: () => Promise<ProductTargetSnapshot>,
    wait: () => Promise<unknown> = () => delay(50),
) {
    for (let index = 0; index <= 30; index++) {
        const { owners, services } = await snapshot();
        assert.equal(services.listening, true, 'Native SSH peer stopped before retirement was witnessed.');
        assert.ok(Object.keys(owners).length === ownerNames.length &&
            ownerNames.every((key) => Object.hasOwn(owners, key) && Number.isSafeInteger(owners[key]) && owners[key] >= 0),
            'Invalid native SSH peer ownership snapshot.');
        if (ownerNames.every((key) => owners[key] === 0)) return { peerListening: true, ownersRemaining: 0 };
        if (index < 30) await wait();
    }
    throw Error('Native SSH peer still owns resources after app quit.');
}
