// Fixed labels only: never interpolate the raw cause, process output, paths or environment.
const gatewayPhases = new Set([
    'current-job-inputs',
    'checkout-identity',
    'service-event',
    'runtime-temp-identity',
    'runtime-namespace-create',
    'toolchain-location',
    'node-tool-bytes',
    'git-tool-bytes',
    'npm-tool-bytes',
    'esbuild-tool-bytes',
    'git-source-provider',
    'source-bridge',
    'source-package-lock',
    'built-archive-readback',
    'archive-inputs',
    'prepare-installation',
    'script-free-npm-ci',
    'installation-census',
    'original-dependency-archives',
    'dependency-origin-comparison',
    'installation-records',
    'runtime-toolchain-binding',
    'canonical-runtime',
    'runtime-records',
    'post-install-tool-recheck',
    'final-owner-closure',
]);
const runtimePhases = new Set([
    'installed-module-load',
    'unused-target-key',
    'unused-target-listen',
    'canonical-cli-health',
    'unused-target-normal-close',
]);

export function gatewayFailurePhaseLine(snapshot) {
    const phase = gatewayPhases.has(snapshot?.failurePhase)
        ? snapshot.failurePhase
        : 'unclassified';
    const candidate = snapshot?.runtime?.failurePhase;
    const runtime =
        phase === 'canonical-runtime' && runtimePhases.has(candidate)
            ? candidate
            : 'not-classified';
    return 'GATEWAY_FAILURE_PHASE=' + phase + ' RUNTIME_PHASE=' + runtime + '\n';
}
