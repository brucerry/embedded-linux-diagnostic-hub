// Private, in-process proof scoped to the exact iterator and its original rejection.
const witnessed = new WeakMap<AsyncGenerator<Uint8Array>, { error: unknown }>();

export function visiblyClosedExportScope<T>(
    open: () => Promise<T>,
    report: (scope: T) => AsyncGenerator<Uint8Array>,
    close: (scope: T) => Promise<true>,
): AsyncGenerator<Uint8Array> {
    let iterator: AsyncGenerator<Uint8Array> | undefined;
    iterator = (async function* () {
        const scope = await open();
        let failure: { error: unknown } | undefined;
        try {
            yield* report(scope);
        } catch (error) {
            failure = { error };
            throw error;
        } finally {
            // A release fault must override the read error and must never issue proof.
            if ((await close(scope)) !== true) throw Error('Export reader cleanup unconfirmed.');
            if (failure && iterator) witnessed.set(iterator, failure);
        }
    })();
    return iterator;
}

export function consumeClosedExportScope(iterator: AsyncGenerator<Uint8Array>, error: unknown) {
    const proof = witnessed.get(iterator);
    if (!proof || !Object.is(proof.error, error)) return false;
    witnessed.delete(iterator);
    return true;
}
