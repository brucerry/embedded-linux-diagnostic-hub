/** Private qualification: a zero count without actual ingress and host observations is not a join. */
export function assertReleaseSaveRetirement(value: unknown) {
    const expected = {
        ingressStatus: 'idle',
        hostObserved: true,
        ownedStatus: 'idle',
        exportOwners: 0,
        legacyExports: 0,
        joined: true,
    } as const;
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw Error('Candidate Save retirement observation absent.');
    const observed = value as Record<string, unknown>;
    for (const [key, want] of Object.entries(expected)) {
        if (!Object.hasOwn(observed, key) || observed[key] !== want)
            throw Error('Candidate Save retirement not verified: ' + key);
    }
    if (Object.keys(observed).length !== Object.keys(expected).length)
        throw Error('Candidate Save retirement has unassessed fields.');
    return { ...expected };
}
