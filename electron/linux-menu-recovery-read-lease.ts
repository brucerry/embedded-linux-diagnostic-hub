import type {
    LinuxModelKernel,
    LinuxModelLease,
    LinuxReservationIdentity,
} from './linux-transaction-model.ts';

function identityParts(value: LinuxReservationIdentity) {
    return [
        value.root, value.uid, value.key, value.token,
        value.owner.pid, value.owner.startTicks, value.owner.executable,
    ] as const;
}

/** Observes only inside the caller's existing reservation and deadline.
 * No acquisition, release, or mutation authority escapes this adapter. */
export function bindMenuRecoveryReadLease(
    kernel: Pick<LinuxModelKernel, 'current'>,
    lease: LinuxModelLease,
    window: Readonly<{ startedMs: number; deadlineMs: number; now(): number }>,
) {
    const current = kernel.current.bind(kernel);
    const handle = lease.handle;
    const expected = identityParts(lease.identity);
    const { startedMs, deadlineMs } = window;
    const now = window.now.bind(window);
    let observedMs = startedMs;
    let failed = false;
    const validTime = () => {
        const t = now();
        if (!Number.isFinite(t) || t < observedMs || t >= deadlineMs) return false;
        observedMs = t;
        return true;
    };
    const verify = async () => {
        if (failed || !validTime()) return false;
        const actual = identityParts(await current(handle));
        return validTime() && actual.every((field, index) => field === expected[index]);
    };
    let running = false;
    return async <T>(observe: () => Promise<T>): Promise<
        { status: 'observed'; value: T } | { status: 'retain' }
    > => {
        if (running || failed) return { status: 'retain' };
        running = true;
        try {
            if (!Number.isFinite(startedMs) || !Number.isFinite(deadlineMs) ||
                !(deadlineMs > startedMs && deadlineMs - startedMs <= 120_000) ||
                !(await verify())) {
                failed = true;
                return { status: 'retain' };
            }
            const value = await observe();
            if (!(await verify())) {
                failed = true;
                return { status: 'retain' };
            }
            return { status: 'observed', value };
        } catch {
            failed = true;
            return { status: 'retain' };
        } finally {
            running = false;
        }
    };
}
