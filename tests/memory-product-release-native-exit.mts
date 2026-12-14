import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createProductNative } from './fixtures/memory-product-native-host';
import { assertReleaseSaveRetirement } from './fixtures/memory-product-release-save-verdict';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hub-release-native-exit-'));
const profile = path.join(root, 'profile');
const started = AbortSignal.timeout(120_000);
const observed = new Set<string>();
const critical = new Set(['native-actual-exit', 'native-will-quit']);
const emit = async (stage: string, data: unknown) => {
    if (critical.has(stage) && observed.has(stage)) throw Error('Duplicate exit evidence: ' + stage);
    if (stage === 'native-will-quit') {
        const receipt = data as { snapshot: { saveRetirement: unknown }; verdict: {verified: boolean} };
        assert.equal(receipt.verdict.verified, true);
        assertReleaseSaveRetirement(receipt.snapshot.saveRetirement);
        assert(observed.has('native-actual-exit'), 'Exit must be independently joined before receipt acceptance.');
    }
    observed.add(stage);
};

const app = await createProductNative({
    profile, gcMode: 'normal', sourceProfile: 'release-1eacd58',
    signal: started, workDeadlineMs: Number(process.hrtime.bigint() / 1000000n) + 110_000, emit,
});
try {
    const page = await app.page.evaluate(async () => {
        const reply = await window.diagnosticHub!.captureStorage!({
            op: 'page', after: 0, limit: 2, through: Number.MAX_SAFE_INTEGER,
        });
        if (!reply.ok) throw Error('Native capture catalogue request failed.');
        return reply.value;
    });
    assert.deepEqual(page, { records: [], next: null });
    const snapshot = await app.snapshot();
    assert(snapshot.capture, 'Stock bridge must open the actual capture host before quit.');
} finally {
    await app.close();
    await app.assertExited();
}
assert(observed.has('native-actual-exit') && observed.has('native-will-quit'));
assert.deepEqual(app.errors(), []);
console.log(JSON.stringify({result:'held-candidate-native-quit-verified', scope:'native empty catalog and normal exit; no gateway, active Save or soak'}));
