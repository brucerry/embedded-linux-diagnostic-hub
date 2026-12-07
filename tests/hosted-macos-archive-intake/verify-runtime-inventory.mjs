import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { inventoryMacPayload, macPayloadIdentity, validateMacPayloadIdentity } from './macos-payload-identity.mjs';
const bundle = process.argv[2];
assert.equal(process.argv.length, 3);
assert.ok(path.isAbsolute(bundle) && path.basename(bundle) === 'Diagnostic Hub.app' &&
    await fs.realpath(bundle) === bundle);
let raw = '';
for await (const chunk of process.stdin) {
    raw += chunk;
    assert.ok(raw.length <= 4096);
}
const expected = JSON.parse(raw);
validateMacPayloadIdentity(expected);
const actual = macPayloadIdentity(await inventoryMacPayload(bundle));
validateMacPayloadIdentity(actual, expected);
assert.deepEqual(actual, expected);
process.stdout.write(actual.inventorySHA256 + '\n');
