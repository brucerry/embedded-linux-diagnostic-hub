/** Test-only lifetime witness for the actual catalog query, including replaced generations. */
export function createProductCatalogJoin() {
    const active = new Set<Promise<unknown>>();
    let sequence = 0;
    return {
        track<T>(transport: string, task: Promise<T>): Promise<T> {
            if (transport !== 'serial') return task;
            if (active.size >= 16) throw Error('Too many active Serial catalog generations.');
            sequence++;
            active.add(task);
            const release = () => { active.delete(task); };
            void task.then(release, release);
            return task;
        },
        async join(timeoutMs = 2000) {
            if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2000)
                throw Error('Invalid Serial catalog join bound.');
            const before = sequence, observed = [...active];
            if (!observed.length) return { joined: 0 };
            let deadline: ReturnType<typeof setTimeout> | undefined;
            try {
                await Promise.race([
                    Promise.all(observed),
                    new Promise<never>((_, reject) => {
                        deadline = setTimeout(
                            () => reject(Error('Serial catalog generation did not settle.')),
                            timeoutMs,
                        );
                    }),
                ]);
            } finally {
                if (deadline !== undefined) clearTimeout(deadline);
            }
            if (active.size || sequence !== before)
                throw Error('Serial catalog generation changed during the joined boundary.');
            return { joined: observed.length };
        },
    };
}
export const productCatalogJoin = createProductCatalogJoin();
export const trackProductCatalog = <T>(transport: string, task: Promise<T>) =>
    productCatalogJoin.track(transport, task);
