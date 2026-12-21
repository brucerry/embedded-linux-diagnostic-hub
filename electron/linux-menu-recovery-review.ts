import { createHash, randomUUID } from 'node:crypto';
import { checkedLinuxMenuFile, type LinuxMenuFile } from './linux-menu-ownership.ts';
import type { LinuxModelLease, LinuxModelScope } from './linux-transaction-model.ts';

type Evidence = Readonly<{
    phase: 'move-issued' | 'staged' | 'restore-issued';
    expectedIntentSHA256: string;
    expectedInstallJournalSHA256: string;
    expectedInstallOwnerSHA256: string;
    expectedShortcut: LinuxMenuFile;
}>;
type Preview = Readonly<{
    operation: 'review-menu-recovery';
    root: string;
    phase: Evidence['phase'];
    reviewSHA256: string;
    requestId: string;
}>;
type Verdict = 'retain' | 'not-observed' | 'staged-observed' | 'restored-observed';
type Port = Readonly<{
    confirm(preview: Preview): Promise<
        | { status: 'confirmed'; operation: Preview['operation']; reviewSHA256: string; requestId: string }
        | { status: 'cancelled' | 'unavailable' }
    >;
    /** Read independent current evidence, not the preview's original object. */
    readLiveEvidence(): Promise<Evidence>;
    observe(selection: Evidence & { scope: LinuxModelScope; lease: LinuxModelLease }): Promise<Verdict>;
}>;

function evidenceKey(scope: LinuxModelScope, input: Evidence) {
    const evidence = structuredClone(input);
    if (!['move-issued', 'staged', 'restore-issued'].includes(evidence.phase) ||
        ![evidence.expectedIntentSHA256, evidence.expectedInstallJournalSHA256,
            evidence.expectedInstallOwnerSHA256].every((x) => /^[0-9a-f]{64}$/.test(x)))
        throw Error('LINUX_MENU_RECOVERY_REVIEW');
    const file = checkedLinuxMenuFile(evidence.expectedShortcut, scope.uid);
    const digest = createHash('sha256').update(JSON.stringify([
        'hub-menu-recovery-review-v1', scope.root, scope.source, scope.stage, scope.previous,
        scope.uid, scope.key, evidence.phase, evidence.expectedIntentSHA256,
        evidence.expectedInstallJournalSHA256, evidence.expectedInstallOwnerSHA256,
        file.identity.dev, file.identity.ino, file.identity.uid, file.bytes, file.sha256,
    ])).digest('hex');
    return { evidence, digest };
}

/** Read-only integration point for an explicit installer review. The native observation
 * must still check the live lease and bytes; a matching prompt reply creates no effect authority. */
export async function reviewLinuxMenuRecovery(
    scopeInput: LinuxModelScope,
    currentLease: LinuxModelLease,
    previouslyReviewed: Evidence,
    ports: Port,
): Promise<Verdict | 'cancelled'> {
    try {
        const scope = structuredClone(scopeInput);
        const lease = { handle: currentLease.handle, identity: structuredClone(currentLease.identity) };
        if (lease.identity.root !== scope.root || lease.identity.uid !== scope.uid ||
            lease.identity.key !== scope.key) return 'retain';
        const review = evidenceKey(scope, previouslyReviewed);
        const preview = Object.freeze({
            operation: 'review-menu-recovery' as const,
            root: scope.root, phase: review.evidence.phase, reviewSHA256: review.digest, requestId: randomUUID(),
        });
        const reply = await ports.confirm(preview);
        if (reply.status === 'cancelled') return 'cancelled';
        if (reply.status !== 'confirmed' || reply.operation !== preview.operation ||
            reply.reviewSHA256 !== review.digest || reply.requestId !== preview.requestId) return 'retain';
        const fresh = evidenceKey(scope, await ports.readLiveEvidence());
        if (fresh.digest !== review.digest) return 'retain';
        return await ports.observe({ ...fresh.evidence, scope, lease });
    } catch {
        return 'retain';
    }
}
