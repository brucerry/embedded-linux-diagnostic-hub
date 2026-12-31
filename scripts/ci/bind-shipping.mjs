// Only this step has the read-only Actions token. Pass a public, bounded identity
// to the test, never a credential or an untrusted command line.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { currentHostedJob } from './shipping-job.mjs';
import { pairNumbers, macInventory } from '../lib/shipping-calibration.mjs';
import { shippingKinds } from '../lib/shipping-workload.mjs';
import { canonicalRecord } from '../lib/release-review.mjs';
const { HUB_SCOPE: kind, HUB_GC: mode, HUB_PURPOSE: purpose, RUNNER_NAME: runner } = process.env;
const identity = await currentHostedJob('Bind this observation to the hosted runner');
assert.ok(shippingKinds.includes(kind) && ['normal', 'forced'].includes(mode));
const pair = purpose === 'calibration' ? Number(process.env.HUB_PAIR) : null;
assert.ok(pair === null || pairNumbers.includes(pair));
assert.ok(['preflight', 'calibration', 'enforcement'].includes(purpose));
let draft = [];
if (process.env.GITHUB_REF === 'refs/tags/v0.6.0') {
    if (kind.startsWith('darwin-'))
        draft = macInventory(
            kind,
            JSON.parse(await fs.readFile('validation/draft-assets.json', 'utf8')),
        );
    assert.ok(purpose !== 'preflight');
    assert.equal(identity.jobKey, pair ? 'calibrate' : 'enforce');
}
await fs.mkdir('validation/shipping', { recursive: true });
await fs.writeFile(
    'validation/shipping/hosted.json',
    canonicalRecord({ ...identity, runner, draft, kind, mode, purpose, pair }),
    { flag: 'wx', mode: 0o600 },
);
