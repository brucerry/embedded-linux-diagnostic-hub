import { probeFields, sshHostCustody } from './memory-product-ownership';

/** Verify a retained host against its own production accounting; no cleanup is requested here. */
export function observeReleaseSshHost(value: unknown) {
    const custody = sshHostCustody(value);
    const row = probeFields(value, ['quiescent']);
    if (!(row.quiescent instanceof Set)) throw Error('Candidate SSH shutdown waiters absent.');
    const host = value as { ownershipSnapshot?: unknown; transportLossPending?: unknown };
    if (typeof host.transportLossPending !== 'boolean')
        throw Error('Candidate SSH transport-loss flag absent.');
    if (host.transportLossPending && custody.details.currentStates !== 1)
        throw Error('Candidate SSH transport-loss timer lacks a current owner.');
    const actual = host.ownershipSnapshot;
    const expected = {
        currentStates: custody.details.currentStates,
        retiringStates: custody.details.retiringStates,
        producers: custody.details.producers,
        readers: custody.reader,
        pendingAcks: custody.ack,
        pendingDataBytes: custody.details.pendingDataBytes,
        shutdownWaiters: row.quiescent.size,
    };
    const checked = probeFields(actual, Object.keys(expected));
    for (const [name, count] of Object.entries(expected))
        if (checked[name] !== count) throw Error('Candidate SSH owner mismatch: ' + name);
    if (Object.keys(checked).length !== Object.keys(expected).length)
        throw Error('Candidate SSH snapshot has unassessed fields.');
    return {
        ...custody, cleanup: custody.cleanup + row.quiescent.size + Number(host.transportLossPending),
        details: { ...custody.details, ...expected, transportLossPending: host.transportLossPending },
    };
}
