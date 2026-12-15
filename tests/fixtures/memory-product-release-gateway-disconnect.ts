/** Reviewed against exact GatewayClient 2a6afabb…; observation only, no abort or state change. */
export function observeReleaseGatewayDisconnect(client: unknown) {
    if (!client || typeof client !== 'object' || Array.isArray(client))
        throw Error('Gateway disconnect observation unavailable.');
    const row = client as Record<string, unknown>;
    for (const field of ['sessionId', 'pendingDisconnect', 'failedDisconnectId'])
        if (!Object.hasOwn(row, field)) throw Error('Gateway disconnect field unavailable: ' + field);
    if (typeof row.sessionId !== 'string' || typeof row.failedDisconnectId !== 'string')
        throw Error('Gateway disconnect identity malformed.');
    const pending = row.pendingDisconnect as Record<string, unknown> | undefined;
    if (pending !== undefined && (!pending || typeof pending !== 'object' ||
        typeof pending.id !== 'string' || !pending.id || !Object.hasOwn(pending, 'attempt') ||
        !(pending.task instanceof Promise)))
        throw Error('Gateway disconnect owner malformed.');
    return {
        pendingDisconnect: Number(pending !== undefined),
        failedDisconnect: Number(row.failedDisconnectId !== ''),
        joined: pending === undefined && row.failedDisconnectId === '' && row.sessionId === '',
    };
}
