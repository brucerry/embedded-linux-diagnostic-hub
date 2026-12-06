type Phase = 'read' | 'capture' | 'terminal' | 'writer' | 'bookkeeping';
type Counters = Record<Phase, { calls: number; ns: number }>;
export function createSerialReceiveTiming(now = () => performance.now()) {
    let active: { counts: Counters; started: number } | undefined;
    return {
        begin() {
            if (active) throw Error('Serial receive timing already started.');
            active = { started: now(), counts: {
                read: { calls: 0, ns: 0 },
                capture: { calls: 0, ns: 0 },
                terminal: { calls: 0, ns: 0 },
                writer: { calls: 0, ns: 0 },
                bookkeeping: { calls: 0, ns: 0 },
            } };
        },
        mark() { return active ? { launch: active, start: now() } : undefined; },
        add(phase: Phase, mark: { launch: NonNullable<typeof active>; start: number } | undefined) {
            if (!mark || mark.launch !== active) return;
            const ns = Math.round((now() - mark.start) * 1e6), row = active!.counts[phase];
            if (!Number.isSafeInteger(ns) || ns < 0 || row.calls >= 8192)
                throw Error('Invalid or over-budget Serial receive timing.');
            row.calls++;
            row.ns += ns;
        },
        finish() {
            if (!active) throw Error('Serial receive timing not started.');
            const { counts, started } = active;
            active = undefined;
            return { counts, elapsedMs: Math.round(now() - started) };
        },
    };
}
export const serialReceiveTiming = createSerialReceiveTiming();
