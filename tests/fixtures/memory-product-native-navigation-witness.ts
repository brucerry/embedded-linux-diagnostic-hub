import assert from 'node:assert/strict';
import { assertReleaseSaveRetirement } from './memory-product-release-save-verdict';

export function assertNativeNavigationEpoch(before: unknown, after: unknown) {
    assert.ok(typeof before === 'number' && Number.isSafeInteger(before) && before >= 0,
        'Original capture generation is unverified.');
    assert.ok(typeof after === 'number' && Number.isSafeInteger(after) && after > before,
        'Actual navigation did not rotate the capture generation.');
    return { before, after };
}

/** Preserve the real boundary; a renderer changing URL is not evidence of host cleanup. */
export function assertNativeNavigationRetirement(evidence: {
    beforeEpoch: unknown;
    afterEpoch: unknown;
    heldReadObserved: unknown;
    saveRetirement: unknown;
    beforeCatalog: readonly string[];
    afterCatalog: readonly string[];
}) {
    const navigation = assertNativeNavigationEpoch(evidence.beforeEpoch, evidence.afterEpoch);
    assert.equal(evidence.heldReadObserved, true, 'Fault must be held before the real reload.');
    assertReleaseSaveRetirement(evidence.saveRetirement);
    assert.ok(evidence.beforeCatalog.length > 0 && new Set(evidence.beforeCatalog).size === evidence.beforeCatalog.length,
        'Independent sealed catalogue identity is absent or duplicated.');
    assert.deepEqual([...evidence.afterCatalog].sort(), [...evidence.beforeCatalog].sort(),
        'Sealed capture catalogue changed across reload.');
    return { navigation, sealedCount:evidence.beforeCatalog.length, nativeSaveRetired:true };
}
