export function reviewFailureKind(error: unknown): string {
    if (!(error instanceof Error)) return 'other';
    switch (error.message) {
        case 'busy or uninspectable model slot': return 'activity-incomplete';
        case 'complete parent identities required': return 'parent-inventory-incomplete';
        case 'unsafe model parent': return 'parent-identity-refused';
        case 'source parent binding differs': return 'source-parent-mismatch';
        case 'aliased model parents': return 'parent-alias';
        case 'ERR_DH_LINUX_DRIVER_PREPARATION': return 'driver-preparation-missing';
        case 'model unverified bytes': return 'source-bytes-refused';
        case 'source version': return 'source-version-refused';
        default: return 'other';
    }
}
