import { observeNativeCapture } from './memory-product-native-main-state';

type OwnershipState = 'idle' | 'active' | 'unresolved';
function observedState(value: unknown, field: 'status' | 'state'): OwnershipState {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value,field))
        throw Error('Candidate native ownership port absent: ' + field);
    const method=(value as Record<string,unknown>)[field];
    if (typeof method !== 'function') throw Error('Candidate native ownership port malformed.');
    const state=method.call(value);
    if(state !== 'idle' && state !== 'active' && state !== 'unresolved')
        throw Error('Candidate native ownership state unassessed.');
    return state;
}
/** Private candidate observer; requires exact trusted main ports and does not admit source. */
export function observeCandidateNativeCapture(host: unknown, router: unknown) {
    const ingress=observedState(router,'state');
    const legacy=observeNativeCapture(host);
    if (!legacy) {
        if (ingress !== 'idle') throw Error('Capture host absent while native export ingress is owned.');
        return null;
    }
    if(!host || typeof host !== 'object' || !Object.hasOwn(host,'ownedResultsExport'))
        throw Error('Candidate native result registry absent.');
    const registry=observedState((host as {ownedResultsExport:unknown}).ownedResultsExport,'status');
    const native=host as {legacyExports?: unknown;exports?: unknown;store?: unknown};
    if (!(native.legacyExports instanceof Set) || !(native.exports instanceof Set))
        throw Error('Candidate native legacy export registry absent.');
    // Legacy writers are a subset of the host's exporter set, not an extra count.
    for (const writer of native.legacyExports)
        if (!native.exports.has(writer)) throw Error('Candidate legacy writer custody inconsistent.');
    if (!native.store || typeof native.store !== 'object' ||
        !Object.hasOwn(native.store,'catalogCloseFailure') ||
        !Object.hasOwn(native.store,'catalogUnconfirmedFile'))
        throw Error('Candidate SQLite custody fields absent.');
    const store=native.store as {catalogCloseFailure?:unknown;catalogUnconfirmedFile?:unknown};
    // Sticky close failure remains ownership even when catalog identity disappears.
    const retained=Number(store.catalogCloseFailure !== undefined)+
        Number(store.catalogUnconfirmedFile !== undefined);
    // Count ownership layers separately, including unresolved retirement.
    // Preserve the old snapshot names so existing zero-owner shutdown checks still fail closed.
    return {...legacy,owners:{...legacy.owners,
        export: legacy.owners.export+Number(ingress !== 'idle')+Number(registry !== 'idle'),
        cleanup: legacy.owners.cleanup+retained}};
}
