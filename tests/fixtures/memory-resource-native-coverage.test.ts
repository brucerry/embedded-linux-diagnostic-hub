import assert from 'node:assert/strict';
import test from 'node:test';
import {
    requiredProductCoverage, soakCoverage, viewerCoverage, nativeCatalogRetirementCase,
} from './memory-resource-core';
import { requirements } from './memory-resource-verdict';
import { aggregateSupported } from './memory-product-aggregate-contract';

test('native replaces only the unavailable IndexedDB versionchange case', () => {
    const desktop = requiredProductCoverage('desktop');
    assert.equal(desktop.length, soakCoverage.length);
    assert.equal(new Set(desktop).size, soakCoverage.length);
    assert.deepEqual(desktop.filter((id) => id !== nativeCatalogRetirementCase),
        soakCoverage.filter((id) => id !== 'versionchange'));
    assert.ok(!desktop.includes('versionchange'));
    for (const lane of ['browser', 'gateway'])
        assert.deepEqual(requiredProductCoverage(lane), [...soakCoverage]);
    assert.throws(() => requiredProductCoverage('unknown'));
});

test('native evidence cannot waive retirement and browser evidence cannot substitute', () => {
    const native = requirements(false, [...soakCoverage], true, 'desktop');
    assert.equal(native.coverage.length, soakCoverage.length + viewerCoverage.length);
    assert.deepEqual(native.coverage, aggregateSupported(true, 'desktop'));
    assert.ok(native.coverage.includes(nativeCatalogRetirementCase));
    assert.ok(!native.coverage.includes('versionchange'));
    assert.ok(![...soakCoverage, ...viewerCoverage].includes(nativeCatalogRetirementCase as never));
    const browser = requirements(false, native.coverage, true, 'browser');
    assert.ok(browser.coverage.includes('versionchange'));
    assert.ok(!browser.coverage.includes(nativeCatalogRetirementCase));
    assert.deepEqual(browser.owners, native.owners);
    assert.deepEqual(requirements(true, ['component-only'], false, 'desktop').coverage,
        ['component-only']);
});
