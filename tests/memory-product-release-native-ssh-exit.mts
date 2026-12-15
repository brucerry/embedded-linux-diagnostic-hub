import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createProductNative } from './fixtures/memory-product-native-host';
import { createProductGateway } from './fixtures/memory-product-gateway';
import { connectProductNativeSsh } from './fixtures/memory-product-native-ssh-ui';
import { assertReleaseSaveRetirement } from './fixtures/memory-product-release-save-verdict';

const sourceProfile = 'release-1eacd58';
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hub-native-ssh-exit-'));
const signal = AbortSignal.timeout(150_000);
const workDeadlineMs = Number(process.hrtime.bigint() / 1000000n) + 135_000;
let joined = false, receiptVerified = false;
const emit = async (stage: string, data: unknown) => {
    if (stage === 'native-actual-exit') {
        assert.equal(joined, false);
        assert.deepEqual(data, {code: 0, signal: null});
        joined = true;
    }
    if (stage === 'native-will-quit') {
        assert.ok(joined && !receiptVerified);
        const receipt = data as { snapshot: { saveRetirement: unknown }; verdict: { verified: boolean } };
        assert.equal(receipt.verdict.verified, true);
        assertReleaseSaveRetirement(receipt.snapshot.saveRetirement);
        receiptVerified = true;
    }
};
const scope = { sourceProfile, signal, workDeadlineMs, gcMode: 'normal', emit } as const;
const gateway = await createProductGateway({ ...scope, origin: 'http://127.0.0.1:9', profile: path.join(root, 'target') });
try {
    const app = await createProductNative({ ...scope, profile: path.join(root, 'desktop') });
    try {
        assert.deepEqual(await app.page.evaluate(() => window.memoryProduct.catalog()), []);
        await connectProductNativeSsh(app.page, gateway);
        const pre = await app.snapshot();
        assert.equal(pre.ssh.connected, true);
        assert.equal(pre.sshHasResources, true);
        const peer = await gateway.snapshotOwners();
        assert.equal(peer.target.owners.clients, 1);
        // Electron uses native SSH, not the HTTP gateway. Keep the independent peer alive
        // while the app quits so peer shutdown cannot counterfeit client retirement.
        assert.equal(peer.streams.sessions, 0);
    } finally {
        await app.close();
        await app.assertExited();
    }
    assert.ok(joined && receiptVerified);
    assert.deepEqual(app.errors(), []);
    for (let i = 0; ; i++) {
        const peer = await gateway.snapshotOwners();
        assert.equal(peer.target.services.listening, true);
        if (Object.values(peer.target.owners).every((n) => n === 0)) break;
        assert.ok(i < 30, 'Independent peer still observed native SSH resources after quit.');
        await delay(50, undefined, { signal });
    }
} finally {
    await gateway.close();
    await gateway.assertExited();
}
await fs.rm(root, { recursive: true, force: true });
console.log(JSON.stringify({result:'exact-diagnostic-native-ssh-retired-on-quit', scope:'synthetic loopback peer, one session, no soak'}));
