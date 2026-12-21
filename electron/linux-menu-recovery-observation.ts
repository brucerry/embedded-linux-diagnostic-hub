import { createHash } from 'node:crypto';
import type { LinuxModelKernel, LinuxModelLease } from './linux-transaction-model.ts';
import { bindMenuRecoveryReadLease } from './linux-menu-recovery-read-lease.ts';

type Phase = 'move-issued' | 'staged' | 'restore-issued';
type Slot = 'exact-owned' | 'verified-absent' | 'foreign' | 'unknown';
type View = Readonly<{ original: Slot; staging: Slot; intentSHA256: string }>;
type Result = 'not-observed' | 'staged-observed' | 'restored-observed' | 'retain';

/** Diagnostic observation only. Parent descriptors and trusted intent are
 * established by the outer installer. This adapter cannot replay an effect. */
export async function observeLinuxMenuRecovery(
    kernel: Pick<LinuxModelKernel, 'current'>,
    lease: LinuxModelLease,
    window: Readonly<{ startedMs: number; deadlineMs: number; now(): number }>,
    phase: Phase,
    intentSHA256: string,
    observe: () => Promise<View>,
): Promise<Result> {
    if (!/^[0-9a-f]{64}$/.test(intentSHA256)) return 'retain';
    if (phase !== 'move-issued' && phase !== 'staged' && phase !== 'restore-issued')
        return 'retain';
    const read = bindMenuRecoveryReadLease(kernel, lease, window);
    const assessment = await read(async () => {
        const { original, staging, intentSHA256: firstIntent } = await observe();
        if (firstIntent !== intentSHA256) return 'retain';
        const second = await observe();
        if (second.intentSHA256 !== intentSHA256 || second.original !== original ||
            second.staging !== staging) return 'retain';
        if (original === 'verified-absent' && staging === 'exact-owned')
            return phase === 'restore-issued' ? 'not-observed' : 'staged-observed';
        if (original === 'exact-owned' && staging === 'verified-absent') {
            if (phase === 'move-issued') return 'not-observed';
            if (phase === 'restore-issued') return 'restored-observed';
        }
        return 'retain';
    });
    return assessment.status === 'observed' ? assessment.value : 'retain';
}


type RecoveryReadPort = Readonly<{
    readIntent: () => Promise<Buffer | null>;
    readSlots: () => Promise<Readonly<{ original: Slot; staging: Slot }>>;
}>;

const MAX_INTENT_BYTES = 8192;
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** Accept bytes from a private, descriptor-checked intent reader. The reference
 * digest must come from the independently reviewed intent, never from this port. */
export async function observeLinuxMenuRecoveryFromIntent(
    kernel: Pick<LinuxModelKernel, 'current'>,
    lease: LinuxModelLease,
    window: Readonly<{ startedMs: number; deadlineMs: number; now: () => number }>,
    phase: Phase,
    expectedIntentSHA256: string,
    port: RecoveryReadPort,
): Promise<Result> {
    const matchingIntent = async () => {
        const bytes = await port.readIntent();
        return bytes !== null && bytes.length > 0 && bytes.length <= MAX_INTENT_BYTES &&
            sha256(bytes) === expectedIntentSHA256;
    };
    const unavailable = { original: 'unknown', staging: 'unknown', intentSHA256: '' } as const;
    return observeLinuxMenuRecovery(kernel, lease, window, phase, expectedIntentSHA256, async () => {
        if (!(await matchingIntent())) return unavailable;
        const slots = await port.readSlots();
        if (!(await matchingIntent())) return unavailable;
        return { ...slots, intentSHA256: expectedIntentSHA256 };
    });
}
