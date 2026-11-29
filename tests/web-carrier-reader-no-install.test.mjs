import assert from 'node:assert/strict';
import test from 'node:test';

test('the Web carrier reader can load with no package install', async () => {
    const reader = await import('../scripts/lib/archive-service-readback.mjs');
    assert.equal(typeof reader.observeArchiveReadback, 'function');
    assert.equal(typeof reader.requireArchiveReleaseProvenance, 'function');
});
