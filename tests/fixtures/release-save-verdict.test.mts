import assert from 'node:assert/strict';
import test from 'node:test';
import { assertReleaseSaveRetirement } from './memory-product-release-save-verdict';

const joined = {
    ingressStatus: 'idle', hostObserved: true, ownedStatus: 'idle',
    exportOwners: 0, legacyExports: 0, joined: true,
};
test('explicit idle ingress, observed host and no owners are required', () => {
    assert.deepEqual(assertReleaseSaveRetirement(joined), joined);
    assert.throws(() => assertReleaseSaveRetirement(null), /absent/);
    assert.throws(() => assertReleaseSaveRetirement({ ...joined, hostObserved: false }), /hostObserved/);
    assert.throws(() => assertReleaseSaveRetirement({ ...joined, ingressStatus: 'unresolved' }), /ingressStatus/);
    assert.throws(() => assertReleaseSaveRetirement({ ...joined, ownedStatus: 'active' }), /ownedStatus/);
    assert.throws(() => assertReleaseSaveRetirement({ ...joined, exportOwners: 1 }), /exportOwners/);
    assert.throws(() => assertReleaseSaveRetirement({ ...joined, legacyExports: 1 }), /legacyExports/);
    assert.throws(() => assertReleaseSaveRetirement({ ...joined, joined: false }), /joined/);
    assert.throws(() => assertReleaseSaveRetirement({ ...joined, extraOwner: 1 }), /unassessed/);
});

import { observeReleaseSave } from './memory-product-release-save-observation';
test('observation distinguishes absent host, unresolved ingress and actual join', () => {
    const router = (value: string) => ({ state: () => value });
    const host = { exports: new Set(), legacyExports: new Set(), ownedResultsExport: { status: () => 'idle' } };
    const admitted = observeReleaseSave(router('idle'), host);
    assert.equal(assertReleaseSaveRetirement(admitted).joined, true);
    assert.throws(() => assertReleaseSaveRetirement(observeReleaseSave(router('idle'), undefined)), /hostObserved/);
    assert.throws(() => assertReleaseSaveRetirement(observeReleaseSave(router('unresolved'), host)), /ingressStatus/);
    host.legacyExports.add({});
    assert.throws(() => observeReleaseSave(router('idle'), host), /unaccounted/);
});

import { assertNativeRunIdentity } from './memory-product-native-run-identity';
test('a stale, wrong-process or incomplete quit receipt does not qualify', () => {
    const current = '1c4dbf8c-28d8-4804-877f-f9b766a34e39';
    const old = '6753e227-11d8-48bd-b136-1b9fe411af33';
    assert.doesNotThrow(() => assertNativeRunIdentity({ pid: 341, runId: current }, 341, current));
    assert.throws(() => assertNativeRunIdentity({ pid: 341, runId: old }, 341, current), /mismatch/);
    assert.throws(() => assertNativeRunIdentity({ pid: 342, runId: current }, 341, current), /mismatch/);
    assert.throws(() => assertNativeRunIdentity({ pid: 341 }, 341, current), /mismatch/);
    assert.throws(() => assertNativeRunIdentity({}, 0, current), /malformed/);
});
