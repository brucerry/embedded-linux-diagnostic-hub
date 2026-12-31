import { activityReleaseCustody } from './memory-product-ownership';

/** Read the real React cells without mutating them or rooting detached pages. */
interface Ref<T> {
    current: T;
}
const custodyNames = [
    'arming',
    'armAttempt',
    'cleanupActivity',
    'cleanupActivityRetirement',
    'cleanupClock',
    'cleanupConsoleResults',
    'pendingClockSamples',
] as const;
export type PageCustodyRefs = Record<(typeof custodyNames)[number], Ref<unknown>>;
type PageRecord = {
    inspection: WeakRef<Ref<string | null>>;
    epoch: WeakRef<Ref<number>>;
    custody: WeakRef<Ref<unknown>>[];
    stock?: {
        queue: WeakRef<object>;
        phase: 'mounted' | 'retiring' | 'retired';
    };
};
const records: PageRecord[] = [];
// The values are reachable only through an externally surviving key. Keep the nine
// idle cells observable as a unit, never the runner, activity queue, or React tree.
const retiredCells = new WeakMap<object, readonly Ref<unknown>[]>();
const retiredQueues = new WeakSet<object>();
const pendingRuns = new Set<object>();

/** Observe the complete actual Start continuation, including cancelled pre-arm acquisition. */
export function trackProductPageRun<A extends unknown[], R>(run: (...args: A) => Promise<R>) {
    return function (this: unknown, ...args: A): Promise<R> {
        if (pendingRuns.size >= 256) throw Error('Private Page task observation bound exceeded.');
        const ticket = {};
        pendingRuns.add(ticket); // Reserve before invoking product code or admitting its RPC.
        let task: Promise<R>;
        try {
            task = run.apply(this, args);
        } catch (error) {
            pendingRuns.delete(ticket);
            throw error;
        }
        const release = () => {
            pendingRuns.delete(ticket);
        };
        void task.then(release, release);
        return task; // Identity and original success/rejection are preserved.
    };
}

export function trackProductPageRefs(
    inspection: Ref<string | null>,
    epoch: Ref<number>,
    refs: PageCustodyRefs,
    activityQueue?: object,
) {
    const custody = custodyNames.map((name) => {
        const value = refs[name];
        if (!value || !Object.hasOwn(value, 'current'))
            throw Error('Actual Page custody ref absent: ' + name);
        return value;
    });
    for (let index = records.length - 1; index >= 0; index--) {
        const record = records[index];
        if (
            !record.inspection.deref() &&
            !record.epoch.deref() &&
            record.custody.every((ref) => !ref.deref())
        ) {
            assertMayDisappear(record);
            if (!record.stock?.queue.deref()) records.splice(index, 1);
        }
    }
    const existing = records.find((row) => row.inspection.deref() === inspection);
    if (existing) {
        if (
            existing.epoch.deref() !== epoch ||
            existing.custody.some((ref, index) => ref.deref() !== custody[index]) ||
            existing.stock?.phase === 'retired' ||
            existing.stock?.queue.deref() !== activityQueue ||
            !!existing.stock !== !!activityQueue
        )
            throw Error('Actual Page custody identity changed.');
        return existing;
    }
    if (activityQueue) {
        const cells = [inspection, epoch, ...custody];
        if (
            new Set(cells).size !== cells.length ||
            cells.some((cell) => retiredCells.has(cell)) ||
            retiredQueues.has(activityQueue) ||
            records.some(({ stock }) => stock && stock.phase !== 'retired')
        )
            throw Error(
                'Stock Page reused an owner or replaced a page before verified retirement.',
            );
    }
    if (records.length >= 256) throw Error('Private Page ref observation bound exceeded.');
    const record: PageRecord = {
        inspection: new WeakRef(inspection),
        epoch: new WeakRef(epoch),
        custody: custody.map((ref) => new WeakRef(ref)),
        stock: activityQueue ? { queue: new WeakRef(activityQueue), phase: 'mounted' } : undefined,
    };
    records.push(record);
    return record;
}

function assertMayDisappear({ stock }: PageRecord) {
    if (stock && stock.phase !== 'retired')
        throw Error('Stock Page disappeared before verified retirement.');
    const queue = stock?.queue.deref();
    if (queue && activityReleaseCustody(queue).cleanup)
        throw Error('Retired Page resumed activity release work.');
}

// The caller owns this check only while joining the actual unmount. A FlowRunner
// settles before AutomationPage's finally has finished releasing its host lease.
// Keep the exact cells and queue alive through that join, then retain only weak links.
export function beginStockPageRetirement(record: PageRecord) {
    const { stock } = record;
    const inspection = record.inspection.deref(),
        epoch = record.epoch.deref();
    const queue = stock?.queue.deref();
    if (!records.includes(record) || stock?.phase !== 'mounted' || !queue || !inspection || !epoch)
        throw Error('Missing mounted Page custody at retirement.');
    const cells = [
        inspection,
        epoch,
        ...record.custody.map((link) => {
            const cell = link.deref();
            if (!cell) throw Error('Actual Page custody observation incomplete.');
            return cell;
        }),
    ];
    readProductPageCustody();
    const initialEpoch = epoch.current;
    let held: { cells: Ref<unknown>[]; epoch: Ref<number>; queue: object } | undefined = {
        cells,
        epoch,
        queue,
    };
    stock.phase = 'retiring';
    return () => {
        if (stock.phase !== 'retiring' || !held)
            throw Error('Stock Page retirement already settled.');
        const { pages, ...owners } = readProductPageCustody();
        const activity = activityReleaseCustody(held.queue);
        if (activity.details.failed) throw Error('Stock Page activity release failed.');
        if (
            !pages ||
            held.epoch.current <= initialEpoch ||
            activity.cleanup ||
            Object.values(owners).some(Boolean)
        )
            return false;
        for (const cell of held.cells) retiredCells.set(cell, held.cells);
        retiredQueues.add(held.queue);
        held = undefined;
        stock.phase = 'retired';
        return true;
    };
}

export function assertStockPageRetired(record: PageRecord) {
    if (record.stock?.phase !== 'retired') throw Error('Stock Page retirement is unverified.');
    assertMayDisappear(record);
    readProductPageCustody();
}

export function readProductPageCustody() {
    const counts = {
        pages: 0,
        pendingRuns: pendingRuns.size,
        arming: 0,
        armAttempts: 0,
        hostLeases: 0,
        retirementContinuations: 0,
        clockSuspensions: 0,
        consoleSuspensions: 0,
        pendingClockSamples: 0,
    };
    for (const record of records) {
        const values = record.custody.map((ref) => ref.deref());
        const inspection = record.inspection.deref(),
            epoch = record.epoch.deref();
        if (values.every((value) => !value) && !inspection && !epoch) {
            assertMayDisappear(record);
            continue;
        }
        // Missing observations are unsupported, never interpreted as released resources.
        if (values.some((value) => !value) || !inspection || !epoch)
            throw Error('Actual Page custody observation incomplete.');
        if (
            (inspection.current !== null && typeof inspection.current !== 'string') ||
            !Number.isSafeInteger(epoch.current) ||
            epoch.current < 0
        )
            throw Error('Actual Page custody identity shape changed.');
        const [arming, attempt, lease, retire, clock, console, samples] = values.map(
            (ref) => ref!.current,
        );
        if (
            typeof arming !== 'boolean' ||
            (attempt !== null && typeof attempt !== 'symbol') ||
            (lease !== undefined && typeof lease !== 'string') ||
            [retire, clock, console].some(
                (value) => value !== undefined && typeof value !== 'function',
            ) ||
            !Number.isSafeInteger(samples) ||
            (samples as number) < 0
        )
            throw Error('Actual Page custody shape changed.');
        if (record.stock) {
            const queue = record.stock.queue.deref();
            if (record.stock.phase !== 'retired' && !queue)
                throw Error('Missing current Page activity queue.');
            if (record.stock.phase === 'retired') {
                assertMayDisappear(record);
                if (
                    arming ||
                    attempt !== null ||
                    lease !== undefined ||
                    retire ||
                    clock ||
                    console ||
                    samples
                )
                    throw Error('Retired Page resumed work.');
            }
        }
        counts.pages++;
        counts.arming += Number(arming);
        counts.armAttempts += Number(attempt !== null);
        counts.hostLeases += Number(lease !== undefined);
        counts.retirementContinuations += Number(retire !== undefined);
        counts.clockSuspensions += Number(clock !== undefined);
        counts.consoleSuspensions += Number(console !== undefined);
        counts.pendingClockSamples += samples as number;
    }
    return counts;
}
export function readProductPageRefs() {
    for (let index = records.length - 1; index >= 0; index--) {
        const inspection = records[index].inspection.deref(),
            epoch = records[index].epoch.deref();
        if (!inspection || !epoch) continue;
        if (
            (inspection.current !== null && typeof inspection.current !== 'string') ||
            !Number.isSafeInteger(epoch.current) ||
            epoch.current < 0
        )
            throw Error('Actual Page ref shape changed.');
        return { inspectionId: inspection.current, activityEpoch: epoch.current };
    }
    throw Error('Actual Automation Page refs have not been observed.');
}
