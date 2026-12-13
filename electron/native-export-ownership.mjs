import { randomUUID } from 'node:crypto';

/** Owner tokens come exclusively from trusted main-side frame/epoch state. */
export class NativeExportOwnership {
    #active = new Map();
    #retired = new WeakSet();

    start(owner, run) {
        if (!owner || typeof owner !== 'object' || this.#retired.has(owner))
            throw new TypeError('Inactive export owner');
        if (typeof run !== 'function') throw new TypeError('Invalid export operation');
        if (this.#active.size >= 2) throw new Error('Native export limit reached');
        const handle = randomUUID(),
            controller = new AbortController();
        const completion = Promise.resolve()
            .then(async () => {
                const status = await run(controller.signal);
                if (
                    !['saved', 'cancelled', 'dismissed'].includes(status) ||
                    (status === 'cancelled' && !controller.signal.aborted)
                )
                    throw new Error('Invalid terminal export state');
                return status;
            })
            .finally(() => this.#active.delete(handle));
        this.#active.set(handle, { owner, controller, completion });
        return { handle, completion };
    }

    async cancel(owner, handle) {
        const operation = this.#active.get(handle);
        if (!operation || operation.owner !== owner || this.#retired.has(owner))
            return 'not-active';
        operation.controller.abort();
        // Cancellation request is not the verdict. In particular a completed commit stays saved.
        return operation.completion;
    }

    async retire(owner) {
        this.#retired.add(owner);
        const operations = [...this.#active.values()].filter((x) => x.owner === owner);
        for (const operation of operations) operation.controller.abort();
        return Promise.allSettled(operations.map((x) => x.completion));
    }
}
