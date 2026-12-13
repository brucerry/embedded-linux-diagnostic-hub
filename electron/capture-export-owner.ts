import { isOwnedCaptureExportAbort } from './capture-store';
type Verdict = 'saved' | 'dismissed' | 'cancelled';
type Job = {
    owner: object;
    id: number;
    abort: AbortController;
    result: Promise<Verdict>;
    blocked: boolean;
};
export function ownedNativeExport(isRetirementFailure: (error: unknown) => boolean) {
    const high = new WeakMap<object, number>(),
        revoked = new WeakSet<object>();
    let active: Job | undefined;
    function valid(owner: object, id: number) {
        if (!Number.isSafeInteger(id) || id < 1 || revoked.has(owner))
            throw Error('Invalid or retired export request');
    }
    return {
        start(
            owner: object,
            id: number,
            run: (signal: AbortSignal) => Promise<boolean>,
        ): Promise<Verdict> {
            valid(owner, id);
            if (active) throw Error('Native export ownership busy');
            if (id <= (high.get(owner) ?? 0)) throw Error('Stale native export request');
            high.set(owner, id);
            const abort = new AbortController();
            const j = { owner, id, abort, blocked: false } as Job;
            j.result = Promise.resolve()
                .then(() => run(abort.signal))
                .then(
                    (saved): Verdict => (saved ? 'saved' : 'dismissed'),
                    (error: unknown): Verdict => {
                        if (isRetirementFailure(error)) {
                            j.blocked = true;
                            throw error;
                        }
                        if (isOwnedCaptureExportAbort(error, abort.signal)) return 'cancelled';
                        throw error;
                    },
                )
                .finally(() => {
                    if (active === j && !j.blocked) active = undefined;
                });
            active = j;
            return j.result;
        },
        cancel(owner: object, id: number) {
            valid(owner, id);
            if (!active || active.owner !== owner || active.id !== id)
                throw Error('Foreign or stale export');
            active.abort.abort();
            return active.result;
        },
        reset(owner: object) {
            revoked.add(owner);
            if (active?.owner !== owner) return Promise.resolve(undefined);
            active.abort.abort();
            return active.result;
        },
        shutdown() {
            if (!active) return Promise.resolve(undefined);
            active.abort.abort();
            return active.result;
        },
        status() {
            return active ? (active.blocked ? 'unresolved' : 'active') : 'idle';
        },
    };
}
