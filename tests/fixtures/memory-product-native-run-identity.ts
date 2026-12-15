/** Match a test-only quit receipt to this launch, in addition to joining actual process exit. */
export function assertNativeRunIdentity(receipt: unknown, pid: unknown, runId: string) {
    if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 0 ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(runId))
        throw Error('Expected native run identity malformed.');
    if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt) ||
        !Object.hasOwn(receipt, 'pid') || !Object.hasOwn(receipt, 'runId') ||
        (receipt as Record<string, unknown>).pid !== pid || (receipt as Record<string, unknown>).runId !== runId)
        throw Error('Native quit receipt identity mismatch.');
}
