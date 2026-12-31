import assert from 'node:assert/strict';

// A cycle is a complete pair of user-initiated runs, a verified read and an acknowledged
// disconnect. Slower cases are added to those cycles. The catalog always returns to the
// same comparable membership shape, including after the intentionally very large capture.
export const shippingProfile = 'shipping-ui-mixed/v1';
export const shippingKinds = [
    'win32-x64',
    'linux-folder',
    'linux-appimage',
    'darwin-arm64',
    'darwin-x64',
    'chromium',
    'firefox',
    'webkit',
    'gateway',
];
export const primaryBytes = 65536;
export const largeBytes = 33 * 1024 ** 2;
export const phaseCount = { warmup: 12, measured: 100 };
export const lifecycleCases = [
    'pending-open',
    'held-write-cancel',
    'timeout',
    'owner-loss',
    'stale-generation',
    'repeat-delay',
    'page-navigation',
    'unmount-remount',
];
export function planShippingCycle(kind, phase, ordinal) {
    assert.ok(shippingKinds.includes(kind));
    assert.ok(phase === 'warmup' || phase === 'measured');
    assert.ok(Number.isSafeInteger(ordinal) && ordinal >= 0 && ordinal < phaseCount[phase]);
    const warm = phase === 'warmup',
        round = ordinal % 20;
    const large = warm ? ordinal === 2 : [4, 36, 68, 88].includes(ordinal);
    const counts = [1, 2, 1, 3];
    const diskRecords = counts[ordinal % 4];
    const lifecycleIndex = warm
        ? [4, 8].indexOf(ordinal)
        : [1, 3, 5, 7, 11, 13, 15, 17].indexOf(round);
    const lifecycle = lifecycleIndex < 0 ? null : lifecycleCases[lifecycleIndex];
    const loss = !warm && round === 14;
    const manual = warm ? ordinal === 0 || ordinal === 5 : round === 10;
    const navigation = !warm && round === 18;
    const ssh = loss || manual || navigation || round === 0 || round === 6 || round === 12;
    return {
        phase,
        ordinal,
        serialId: ordinal + (warm ? 1000 : 0),
        payloadBytes: large ? largeBytes : primaryBytes,
        diskRecords,
        stateKey: (ordinal % 2 ? 'growing/' : 'constant/') + diskRecords,
        diskBytes: diskRecords === 1 ? 81 : diskRecords === 2 ? 162 : 162 + primaryBytes + 17,
        lifecycle,
        ssh,
        loss,
        manual,
        navigation,
        collection: kind === 'gateway' && !ssh,
        viewer: warm ? ordinal === 7 : round === 8,
        faults: warm ? ordinal === 9 : round === 2,
        results: warm ? ordinal === 10 : [9, 49, 89].includes(ordinal),
        crossPage: !warm && [9, 89].includes(ordinal),
        reopen: !warm && [23, 63].includes(ordinal),
        passive:
            !warm &&
            [25, 65].includes(ordinal) &&
            ['chromium', 'firefox', 'webkit', 'gateway'].includes(kind),
    };
}

const soakCoverage = [
    'run-success',
    'run-repeat-delay',
    'cancel-start',
    'cancel-write',
    'cancel-append',
    'cancel-seal',
    'cancel-outcome',
    'quota-before-begin',
    'quota-append',
    'timeout',
    'owner-loss',
    'same-generation-rearm',
    'stale-generation',
    'connect-disconnect',
    'pending-open',
    'blocked-write',
    'server-loss',
    'client-loss',
    'manual-pty-separate',
    'stdout-stderr',
    'transport-switch',
    'page-switch-active',
    'hide-show',
    'unmount-remount',
    'reload',
    'versionchange',
    'large-slow-capture',
    'search-page-offscreen-selection',
    'export-json',
    'export-csv',
    'export-markdown',
    'export-text',
    'export-cancel',
    'export-failure',
    'clear-reopen',
    'constant-catalog',
    'bounded-growing-catalog',
];
const viewerCoverage = [
    'viewer-open-close-live',
    'viewer-pointer-keyboard',
    'viewer-reduced-motion',
    'viewer-svg',
    'viewer-png',
    'viewer-pdf',
    'viewer-export-cancel-failure',
    'viewer-unmount',
];
export function shippingScope(kind) {
    assert.ok(shippingKinds.includes(kind));
    if (kind === 'gateway') return 'gateway';
    if (['chromium', 'firefox', 'webkit'].includes(kind)) return 'web';
    return 'desktop-' + (kind.startsWith('linux-') ? 'linux-x64' : kind);
}
export function shippingCases(kind) {
    const desktop = shippingScope(kind).startsWith('desktop-');
    // SQLite has no upgrade event. Its required physical stale-index rebuild is observed
    // across two complete exits. The web/gateway lanes must deliver a real versionchange.
    return [
        ...soakCoverage.map((name) =>
            desktop && name === 'versionchange' ? 'native-stale-catalog-rebuild' : name,
        ),
        ...viewerCoverage,
    ].sort();
}
export const supportedModes = ['normal', 'forced'];
export function shippingLane(kind) {
    const scope = shippingScope(kind);
    return scope === 'web' ? 'browser' : scope === 'gateway' ? 'gateway' : 'desktop';
}
// Spread complete work through both measurement windows. The fraction is a pacing
// target only. A slow host still has to perform every operation before the hard deadline.
export function shippingWeight(kind, plan) {
    return (
        4 +
        (plan.ssh ? 11 : plan.collection ? 3 : 0) +
        (plan.loss ? 12 : 0) +
        (plan.navigation ? 3 : 0) +
        (plan.payloadBytes === largeBytes ? (kind === 'webkit' ? 120 : 55) : 0) +
        (plan.viewer ? 7 : 0) +
        (plan.reopen ? 32 : 0) +
        (plan.crossPage ? 26 : plan.results ? 10 : 0) +
        (plan.lifecycle ? 3 : 0) +
        (plan.faults ? 5 : 0) +
        (plan.passive ? 9 : 0)
    );
}
