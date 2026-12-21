import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewLinuxMenuRecovery } from '../electron/linux-menu-recovery-review.ts';

const scope = { root: '/fixture/app', source: '/fixture/source', stage: '/fixture/stage',
    previous: '/fixture/previous', uid: 1000, key: 'fixture-key' };
const lease = { handle: {}, identity: { root: scope.root, uid: scope.uid, key: scope.key,
    token: 'fixture-current', owner: { pid: 1, startTicks: '1', executable: '/fixture/runtime' } } };
const witness = {
    phase: 'move-issued' as const, expectedIntentSHA256: 'a'.repeat(64),
    expectedInstallJournalSHA256: 'b'.repeat(64), expectedInstallOwnerSHA256: 'c'.repeat(64),
    expectedShortcut: { identity: { dev: 10, ino: 20, uid: 1000 }, bytes: 9, sha256: 'd'.repeat(64) },
};

test('explicit matching review passes only freshly verified evidence to the read-only observer', async () => {
    const sequence: string[] = [];
    const output = await reviewLinuxMenuRecovery(scope, lease, witness, {
        async confirm({ operation, reviewSHA256, requestId }) {
            sequence.push('prompt');
            assert.equal(operation, 'review-menu-recovery');
            return { status: 'confirmed', operation, reviewSHA256, requestId };
        },
        async readLiveEvidence() { sequence.push('fresh'); return structuredClone(witness); },
        async observe(selection) {
            sequence.push('read');
            assert.strictEqual(selection.lease.handle, lease.handle);
            assert.deepEqual(selection.scope, scope);
            assert.equal(selection.expectedInstallOwnerSHA256, witness.expectedInstallOwnerSHA256);
            return 'staged-observed';
        },
    });
    assert.equal(output, 'staged-observed');
    assert.deepEqual(sequence, ['prompt', 'fresh', 'read']);
});
test('cancel, mismatch, stale evidence and a different reservation never reach native inspection', async () => {
    for (const mode of ['cancel', 'reply', 'phase', 'owner', 'inode', 'reservation'] as const) {
        let prompts = 0, liveReads = 0, observations = 0;
        const selected = mode === 'reservation'
            ? { ...lease, identity: { ...lease.identity, key: 'wrong' } } : lease;
        const output = await reviewLinuxMenuRecovery(scope, selected, witness, {
            async confirm({ operation, reviewSHA256, requestId }) {
                prompts++;
                return mode === 'cancel' ? { status: 'cancelled' } : { status: 'confirmed',
                    operation, requestId, reviewSHA256: mode === 'reply' ? '0'.repeat(64) : reviewSHA256 };
            },
            async readLiveEvidence() {
                liveReads++;
                if (mode === 'phase') return { ...witness, phase: 'restore-issued' };
                if (mode === 'owner') return { ...witness, expectedInstallOwnerSHA256: '0'.repeat(64) };
                if (mode === 'inode') return { ...witness, expectedShortcut: {
                    ...witness.expectedShortcut, identity: { ...witness.expectedShortcut.identity, ino: 21 },
                } };
                return witness;
            },
            async observe() { observations++; return 'staged-observed'; },
        });
        assert.equal(output, mode === 'cancel' ? 'cancelled' : 'retain');
        assert.equal(prompts, mode === 'reservation' ? 0 : 1);
        assert.equal(liveReads, ['phase', 'owner', 'inode'].includes(mode) ? 1 : 0);
        assert.equal(observations, 0);
    }
});


test('an earlier reply cannot confirm a new review even when the evidence is identical', async () => {
    let first: { status: 'confirmed'; operation: 'review-menu-recovery';
        reviewSHA256: string; requestId: string } | undefined;
    let reads = 0;
    assert.equal(await reviewLinuxMenuRecovery(scope, lease, witness, {
        async confirm({ operation, reviewSHA256, requestId }) {
            first = { status: 'confirmed', operation, reviewSHA256, requestId };
            return first;
        },
        async readLiveEvidence() { reads++; return witness; },
        async observe() { return 'staged-observed'; },
    }), 'staged-observed');
    assert.ok(first);
    const replay = first;
    assert.equal(await reviewLinuxMenuRecovery(scope, lease, witness, {
        async confirm({ requestId }) {
            assert.notEqual(requestId, replay.requestId);
            return replay;
        },
        async readLiveEvidence() { reads++; return witness; },
        async observe() { assert.fail('old reply cannot open native observation'); },
    }), 'retain');
    assert.equal(reads, 1);
});
