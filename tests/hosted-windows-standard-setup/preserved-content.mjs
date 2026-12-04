import assert from 'node:assert/strict';
import path from 'node:path';
import { digest } from '../../scripts/lib/staged-artifact-gate.mjs';
import { readBoundedReceiptBytes } from '../../scripts/lib/bounded-receipt-json.mjs';

// Reserved marker under a disposable profile or an owned report directory.
// No profile data is printed. This does not attest to a native action by itself.
export async function readPreservationMarker(folder) {
    assert.ok(path.isAbsolute(folder));
    const bytes = await readBoundedReceiptBytes(path.join(folder, 'hub-ci-preservation.txt'), 128);
    return { bytes: bytes.byteLength, sha256: digest(bytes) };
}

export async function assertPreservedContent(folder, before) {
    assert.deepEqual(await readPreservationMarker(folder), before,
        'Owned marker changed during the tested action.');
}
