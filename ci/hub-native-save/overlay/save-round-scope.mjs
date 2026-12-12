export function selectedRoundScope(phase, challenge, round, mode) {
    if (!['fail', 'retry'].includes(phase) || typeof challenge !== 'string' ||
        !/^[a-f0-9]{32}$/.test(challenge)) throw Error('invalid Save test request');
    if (mode === 'single' && round === undefined) return ['save-fault'];
    if (mode !== 'cycles' || round !== challenge) throw Error('invalid Save cycle scope');
    return ['save-fault', round];
}
