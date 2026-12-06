/** Private qualification build only. Never imported by the shipping entry. */
export type ProductKind =
    | 'serial'
    | 'runner'
    | 'repository'
    | 'native-repository'
    | 'console-journal'
    | 'gateway'
    | 'ssh-stream-client'
    | 'ssh-stream-host'
    | 'activity-release';
import { CaptureStorageError } from '../../shared/capture-store';
import {
    serialAutomationCustody,
    runnerCustody,
    sshClientCustody,
    sshHostCustody,
    activityReleaseCustody,
    browserExportCustody,
    probeFields,
} from './memory-product-ownership';
import { readProductPageCustody } from './memory-product-page-refs';
type Fields = Record<string, unknown>;
type Tracked = { id: number; kind: ProductKind; value: WeakRef<object> };
const tracked: Tracked[] = [];
let sequence = 0;
const tasks = new WeakMap<object, Map<string, Set<number>>>();
const activeNativeOps = new WeakMap<object, Map<number, string>>();
const nativeOps = new Set([
    'info', 'page', 'begin', 'append', 'seal', 'record', 'result', 'read',
    'pull', 'close', 'fail', 'delete', 'trim', 'remove', 'clear', 'sweep',
]);
function safeNativeOp(request: unknown) {
    const op = request && typeof request === 'object' ? (request as { op?: unknown }).op : null;
    return typeof op === 'string' && nativeOps.has(op) ? op : 'other';
}
export function trackProductTask<T>(
    owner: object,
    kind: 'rpc' | 'httpReader' | 'cleanup',
    task: Promise<T>,
    nativeOp?: string,
): Promise<T> {
    let record = tasks.get(owner);
    if (!record) {
        record = new Map();
        tasks.set(owner, record);
    }
    let active = record.get(kind);
    if (!active) {
        active = new Set();
        record.set(kind, active);
    }
    const id = ++sequence;
    active.add(id);
    let ops = activeNativeOps.get(owner);
    if (nativeOp !== undefined) {
        if (!ops) activeNativeOps.set(owner, (ops = new Map()));
        ops.set(id, nativeOp);
    }
    const release = () => {
        active!.delete(id);
        ops?.delete(id);
    };
    void task.then(release, release);
    return task;
}
type FaultMethod = 'begin' | 'append' | 'seal' | 'record';
type Fault = {
    method: FaultMethod;
    action: 'hold' | 'quota';
    entered: boolean;
    released: boolean;
    release?: () => void;
};
let fault: Fault | undefined;
export const productFaults = {
    arm(method: FaultMethod, action: 'hold' | 'quota') {
        if (fault && !fault.released) throw Error('A private repository fault is already armed.');
        fault = { method, action, entered: false, released: false };
    },
    status() {
        return fault
            ? {
                  method: fault.method,
                  action: fault.action,
                  entered: fault.entered,
                  released: fault.released,
              }
            : null;
    },
    release() {
        if (!fault?.entered || fault.released || !fault.release)
            throw Error('No entered repository gate.');
        fault.release();
        fault.released = true;
    },
    clear() {
        if (fault?.entered && !fault.released && fault.action === 'hold')
            throw Error('Cannot abandon a held repository operation.');
        fault = undefined;
    },
};

export function trackProduct(kind: ProductKind, value: object) {
    // Keep no product object alive merely to inspect it after unmount.
    for (let i = tracked.length - 1; i >= 0; i--)
        if (!tracked[i].value.deref()) tracked.splice(i, 1);
    if (tracked.length >= 256) throw Error('Private product probe inventory exceeded.');
    tracked.push({ id: ++sequence, kind, value: new WeakRef(value) });
    if (kind === 'native-repository' || kind === 'gateway') {
        const row = value as Record<string, (...args: unknown[]) => Promise<unknown>>;
        for (const method of kind === 'native-repository'
            ? ['call']
            : [
                  'request',
                  'connect',
                  'cancelConnect',
                  'disconnect',
                  'openTerminal',
                  'closeTerminal',
              ]) {
            const original = row[method];
            if (typeof original !== 'function')
                throw Error(`Private async boundary missing: ${kind}.${method}`);
            row[method] = function (...args: unknown[]) {
                return trackProductTask(
                    this, 'rpc', original.apply(this, args),
                    kind === 'native-repository' ? safeNativeOp(args[0]) : undefined,
                );
            };
        }
    }
    if (kind === 'repository' || kind === 'native-repository') {
        for (const method of ['begin', 'append', 'seal', 'record'] as const) {
            const instance = value as Record<FaultMethod, (...args: unknown[]) => Promise<unknown>>;
            const original = instance[method];
            if (typeof original !== 'function')
                throw Error(`Repository fault boundary absent: ${method}`);
            instance[method] = async function (...args: unknown[]) {
                const current = fault;
                if (current?.method === method && !current.entered) {
                    current.entered = true;
                    if (current.action === 'quota') {
                        current.released = true;
                        throw new CaptureStorageError(
                            'quota',
                            'Private synthetic repository quota control.',
                        );
                    }
                    await new Promise<void>((resolve) => {
                        current.release = resolve;
                    });
                }
                return original.apply(this, args);
            };
        }
    }
}

export function productInstances(kind: ProductKind): { id: number; value: object }[] {
    return tracked.flatMap((entry) => {
        const value = entry.value.deref();
        return value && entry.kind === kind ? [{ id: entry.id, value }] : [];
    });
}

function fields(value: object, keys: readonly string[]): Fields {
    const row = value as Fields;
    for (const key of keys)
        if (!Object.hasOwn(row, key)) throw Error(`Private product probe field absent: ${key}`);
    return row;
}
const has = (value: unknown) => Number(Boolean(value));
function size(value: unknown, name: string) {
    if (value instanceof Set || value instanceof Map) return value.size;
    if (Array.isArray(value)) return value.length;
    throw Error(`Private product probe collection absent: ${name}`);
}

export function productOwnership() {
    const owners = {
        producer: 0,
        channel: 0,
        writer: 0,
        reader: 0,
        pin: 0,
        export: 0,
        ack: 0,
        rpc: 0,
        httpReader: 0,
        queuedInput: 0,
        cleanup: 0,
    };
    const nativeRpcOperations: Record<string, number> = {};
    const retained: { id: number; kind: ProductKind; details: Record<string, number | boolean> }[] =
        [];
    for (const entry of tracked) {
        const value = entry.value.deref();
        if (!value) continue;
        owners.rpc += tasks.get(value)?.get('rpc')?.size ?? 0;
        for (const op of activeNativeOps.get(value)?.values() ?? [])
            nativeRpcOperations[op] = (nativeRpcOperations[op] ?? 0) + 1;
        owners.httpReader += tasks.get(value)?.get('httpReader')?.size ?? 0;
        owners.cleanup += tasks.get(value)?.get('cleanup')?.size ?? 0;
        if (entry.kind === 'serial') {
            const row = fields(value, [
                'port',
                'opened',
                'reader',
                'writer',
                'opening',
                'reading',
                'writing',
                'closing',
                'queue',
                'queuedBytes',
                'capture',
                'automationOwner',
                'receiveBusy',
                'listeners',
            ]);
            owners.channel += has(row.port || row.opened);
            owners.reader += has(row.reader) + has(row.reading);
            const custody = serialAutomationCustody(row.automationOwner);
            if (row.closing !== undefined) {
                const close = probeFields(row.closing, ['task', 'intent']);
                if (!close.task || typeof (close.task as Promise<unknown>).then !== 'function')
                    throw Error('Private Serial close transaction changed.');
                const intent = probeFields(close.intent, ['deselect', 'selected', 'generation']);
                if (
                    typeof intent.deselect !== 'boolean' ||
                    !Number.isSafeInteger(intent.generation) ||
                    (intent.generation as number) < 0
                )
                    throw Error('Private Serial close intent changed.');
            }
            owners.writer += has(row.writer) + has(row.writing) + custody.writer;
            owners.producer += has(row.capture) + has(row.receiveBusy) + custody.producer;
            owners.queuedInput += size(row.queue, 'serial.queue');
            owners.cleanup += has(row.opening) + has(row.closing) + custody.cleanup;
            retained.push({
                id: entry.id,
                kind: entry.kind,
                details: {
                    listeners: size(row.listeners, 'serial.listeners'),
                    queuedBytes: Number(row.queuedBytes),
                    ...custody.details,
                },
            });
        } else if (entry.kind === 'runner') {
            const custody = runnerCustody(value);
            owners.producer += custody.producer;
            owners.cleanup += custody.cleanup;
            retained.push({
                id: entry.id,
                kind: entry.kind,
                details: custody.details,
            });
        } else if (
            entry.kind === 'ssh-stream-client' ||
            entry.kind === 'ssh-stream-host' ||
            entry.kind === 'activity-release'
        ) {
            const custody =
                entry.kind === 'ssh-stream-client'
                    ? sshClientCustody(value)
                    : entry.kind === 'ssh-stream-host'
                      ? sshHostCustody(value)
                      : activityReleaseCustody(value);
            for (const key of ['producer', 'writer', 'reader', 'ack', 'cleanup'] as const)
                owners[key] += custody[key];
            retained.push({ id: entry.id, kind: entry.kind, details: custody.details });
        } else if (entry.kind === 'repository') {
            const row = fields(value, [
                'active',
                'modifying',
                'closed',
                'opening',
                'initializing',
                'operation',
                'recording',
                'leases',
                'reserving',
                'releasing',
            ]);
            owners.writer +=
                has(row.active) +
                has(row.modifying) +
                has(row.initializing) +
                has(row.operation) +
                has(row.recording);
            owners.pin += size(row.leases, 'repository.leases') + Number(row.reserving);
            owners.cleanup += has(row.opening);
            retained.push({
                id: entry.id,
                kind: entry.kind,
                details: {
                    connectionOpen: !row.closed,
                    releasingBarrierRetained: has(row.releasing),
                },
            });
        } else if (entry.kind === 'native-repository') {
            fields(value, ['transport']);
            retained.push({ id: entry.id, kind: entry.kind, details: { adapterCached: true } });
        } else if (entry.kind === 'gateway') {
            const row = fields(value, [
                'sessionId',
                'connectionAttempt',
                'heartbeat',
                'terminalAbort',
                'clockAbort',
                'listeners',
                'terminalListeners',
            ]);
            owners.channel += has(row.sessionId) + has(row.terminalAbort);
            owners.cleanup += has(row.clockAbort);
            retained.push({
                id: entry.id,
                kind: entry.kind,
                details: {
                    listeners: size(row.listeners, 'gateway.listeners'),
                    terminalListeners: size(row.terminalListeners, 'gateway.terminalListeners'),
                    heartbeat: has(row.heartbeat),
                    connectionAttemptMetadata: has(row.connectionAttempt),
                },
            });
        } else if (entry.kind === 'console-journal') {
            const row = fields(value, [
                'operation',
                'closing',
                'ended',
                'writer',
                'captureWriter',
                'activity',
                'transactions',
                'readers',
            ]);
            owners.writer += has(row.writer) + has(row.captureWriter);
            owners.reader += Number(row.readers);
            owners.cleanup +=
                has(row.operation) +
                has(row.closing && !row.ended) +
                size(row.transactions, 'console.transactions');
            owners.pin += has(row.activity);
            retained.push({
                id: entry.id,
                kind: entry.kind,
                details: { connectionOpen: !row.ended },
            });
        } else {
            // Constructors are never silently accepted without a named lifetime adapter.
            throw Error(`Unsupported private product owner probe: ${entry.kind}`);
        }
    }
    const browserProbe = (globalThis as any).__memoryBrowserExports;
    if (browserProbe !== undefined && typeof browserProbe !== 'function')
        throw Error('Private browser export observer changed.');
    const browserExports = typeof browserProbe === 'function' ? browserProbe() : null;
    if (typeof browserProbe === 'function') {
        const custody = browserExportCustody(browserExports);
        owners.export += custody.export;
        owners.rpc += custody.rpc;
    }
    const pageCustody = readProductPageCustody();
    owners.cleanup +=
        pageCustody.pendingRuns +
        pageCustody.arming +
        pageCustody.armAttempts +
        pageCustody.hostLeases +
        pageCustody.retirementContinuations +
        pageCustody.clockSuspensions +
        pageCustody.consoleSuspensions +
        pageCustody.pendingClockSamples;
    return { owners, nativeRpcOperations, retained, modules: { browserExports, pageCustody } };
}
