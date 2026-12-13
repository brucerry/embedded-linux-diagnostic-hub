import {
    parseNativeCaptureExportRequest,
    type NativeCaptureExportRequest,
} from '../shared/native-capture-export-request';
type Verdict = 'dismissed' | 'cancelled' | 'saved';
type Start = Extract<NativeCaptureExportRequest, { op: 'start' }>;
type Host = {
    exportOwned(
        owner: object,
        id: number,
        format: Start['format'],
        scope: Start['scope'],
    ): Promise<Verdict>;
    cancelOwnedExport(owner: object, id: number): Promise<Verdict>;
};
type Ticket = {
    generation: object;
    id: number;
    pending: Promise<Verdict>;
    host?: Host;
    cancelRequested: boolean;
    blocked: boolean;
    cancellationFailure?: unknown;
};
/** Only accepts a generation after trusted-frame admission in main. */
export function createNativeExportIngress(ports: {
    open(): Promise<Host>;
    admissible(generation: object): boolean;
    unresolved(error: unknown): boolean;
}) {
    let current: Ticket | undefined;
    const high = new WeakMap<object, number>();
    const retired = new WeakSet<object>();
    const check = (generation: object) => {
        if (retired.has(generation) || !ports.admissible(generation))
            throw Error('Native export renderer retired.');
    };
    function requestCancel(t: Ticket) {
        if (t.cancellationFailure !== undefined) throw t.cancellationFailure;
        if (!t.cancelRequested) {
            t.cancelRequested = true;
            if (t.host) {
                try {
                    void t.host.cancelOwnedExport(t.generation, t.id).catch(() => {});
                } catch (e) {
                    t.blocked = true;
                    t.cancellationFailure = e;
                    throw e;
                }
            }
        }
        return t.pending;
    }
    return {
        dispatch(generation: object, input: unknown): Promise<Verdict> {
            check(generation);
            const r = parseNativeCaptureExportRequest(input);
            if (r.op === 'cancel') {
                if (!current || current.generation !== generation || current.id !== r.id)
                    throw Error('Native export request is not current.');
                return requestCancel(current);
            }
            if (current || r.id <= (high.get(generation) ?? 0))
                throw Error('Native export already active or stale.');
            high.set(generation, r.id);
            const t = { generation, id: r.id, cancelRequested: false, blocked: false } as Ticket;
            t.pending = Promise.resolve()
                .then(async () => {
                    const host = await ports.open();
                    if (t.cancelRequested) return 'cancelled';
                    check(generation);
                    const job = host.exportOwned(generation, r.id, r.format, r.scope);
                    t.host = host;
                    return await job;
                })
                .catch((e: unknown) => {
                    if (ports.unresolved(e)) t.blocked = true;
                    throw e;
                })
                .finally(() => {
                    if (current === t && !t.blocked) current = undefined;
                });
            current = t;
            return t.pending;
        },
        retire(generation: object) {
            retired.add(generation);
            if (current?.generation === generation) return requestCancel(current);
            return Promise.resolve(undefined);
        },
        drain() {
            return current ? requestCancel(current) : Promise.resolve(undefined);
        },
        state() {
            return current ? (current.blocked ? 'unresolved' : 'active') : 'idle';
        },
    };
}
