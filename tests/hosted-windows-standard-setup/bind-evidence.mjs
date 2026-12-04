import assert from 'node:assert/strict';
import { digest, hashFile } from './lib/staged-artifact-gate.mjs';
import { WINDOWS_SETUP_ASSET } from './lib/windows-setup-release.mjs';
import { readBoundedReceiptBytes } from './lib/bounded-receipt-json.mjs';
import { bindWindowsColdSetup } from './lib/windows-cold-setup-handoff.mjs';

assert.equal(process.argv.length, 4);
assert.equal(process.platform, 'win32');
assert.equal(process.arch, 'x64');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
const [observation, sourceCommit] = process.argv.slice(2);
assert.match(sourceCommit, /^[a-f0-9]{40}$/);
const setupPath = 'release/' + WINDOWS_SETUP_ASSET;
const paths = { setup: setupPath, descriptor: setupPath + '.info.json', observation,
    manifest: 'release/win-unpacked/diagnostic-hub-setup-payload.json' };
const selected = { sourceCommit, version:'0.6.0', setup: await hashFile(setupPath, WINDOWS_SETUP_ASSET) };
for (const [file, max, field] of [['descriptor',16384,'descriptorSHA256'],
    ['manifest',131072,'payloadManifestSHA256'], ['observation',4096,'observationSHA256']]) {
    selected[field] = digest(await readBoundedReceiptBytes(paths[file],max));
}
const result = await bindWindowsColdSetup(paths, selected);
console.log('::notice title=Cold Windows Setup byte correlation::' + JSON.stringify(result));
