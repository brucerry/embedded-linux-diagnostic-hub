/** Cleanup is required, and a second failure must never destroy the root cause. */
export async function keepCycleFailure<T>(
    work: () => Promise<T>,
    cleanup: () => Promise<void>,
): Promise<T> {
    let result: T;
    try {
        result = await work();
    } catch (primary) {
        try {
            await cleanup();
        } catch (secondary) {
            throw new AggregateError(
                [primary, secondary],
                'Native cycle and its cleanup both failed.',
            );
        }
        throw primary;
    }
    await cleanup();
    return result;
}
