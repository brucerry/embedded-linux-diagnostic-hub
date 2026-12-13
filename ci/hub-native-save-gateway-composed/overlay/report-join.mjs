export function reportJoinState({invoked,legacyPending,ownedPending,ownedCancelPending,requireOwned}) {
    const count=n=>Number.isSafeInteger(n)&&n>=0;
    if (!count(legacyPending)) return 'unobserved';
    if (requireOwned && (!count(ownedPending) || !count(ownedCancelPending))) return 'unobserved';
    if (invoked!==true || legacyPending!==0 ||
        (requireOwned && (ownedPending!==0 || ownedCancelPending!==0))) return 'pending';
    return 'joined';
}
