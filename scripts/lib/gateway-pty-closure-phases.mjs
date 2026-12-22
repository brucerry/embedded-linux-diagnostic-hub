const phases = new Set([
    'fixture-bind',
    'stock-runtime',
    'ready',
    'pre-public-session',
    'post-public-session',
    'terminal-http-request',
    'terminal-http-response',
    'terminal-http-opening',
    'terminal-http-open',
    'terminal-http-ready',
    'terminal-http-nonpass',
    'terminal-http-physical-close',
    'terminal-native-child',
    'terminal-native-marker',
    'terminal-native-nonpass',
    'terminal-native-ssh-eof',
    'terminal-native-ssh-close',
    'terminal-native-joined',
    'session-delete',
    'session-delete-ack',
    'runtime-join',
    'fixture-close',
    'fixture-verify',
    'failed-normal-joins',
]);
const prefix = 'HUB_GATEWAY_PTY_PROGRESS=';
export const gatewayPtyClosurePhase = (phase) => (phases.has(phase) ? prefix + phase : null);
export function knownGatewayPtyProgress(line) {
    return (
        typeof line === 'string' &&
        line.startsWith(prefix) &&
        gatewayPtyClosurePhase(line.slice(prefix.length)) === line
    );
}
