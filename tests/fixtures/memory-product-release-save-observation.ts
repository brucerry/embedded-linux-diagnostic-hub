/** Observe test-main objects directly; never acknowledge or mutate a Save. */
export function observeReleaseSave(router: unknown, host: unknown) {
    function state(value: unknown) {
        if (value !== 'idle' && value !== 'active' && value !== 'unresolved')
            throw Error('Candidate Save owner status unknown.');
        return value;
    }
    const ingress = router as { state?: () => unknown } | undefined;
    const capture = host as {
        exports?: Set<unknown>;
        legacyExports?: Set<unknown>;
        ownedResultsExport?: { status?: () => unknown };
    } | undefined;
    if (typeof ingress?.state !== 'function') throw Error('Candidate Save ingress absent.');
    const ingressStatus = state(ingress.state());
    if (!capture) return { ingressStatus, hostObserved: false, joined: false };
    if (!(capture.exports instanceof Set) || !(capture.legacyExports instanceof Set) ||
        typeof capture.ownedResultsExport?.status !== 'function')
        throw Error('Candidate Save host owner shape changed.');
    for (const owner of capture.legacyExports) {
        if (!capture.exports.has(owner)) throw Error('Candidate legacy Save owner unaccounted.');
    }
    const ownedStatus = state(capture.ownedResultsExport.status());
    const exportOwners = Math.max(capture.exports.size, Number(ownedStatus !== 'idle'), Number(ingressStatus !== 'idle'));
    return { ingressStatus, hostObserved: true, ownedStatus, exportOwners,
        legacyExports: capture.legacyExports.size, joined: exportOwners === 0 };
}
