import assert from 'node:assert/strict';

const phases = Object.freeze([
    'outer-startup',
    'archive-ready',
    'install-context',
    'canonical-archive-inputs',
    'inner-installation-census',
    'inner-dependency-origin',
    'locked-ssh-loader',
    'peer-start',
    'gateway-ready-or-health',
    'browser-open-connection',
    'browser-fill-connection',
    'browser-fingerprint-click',
    'browser-fingerprint-http-or-dom',
    'browser-fingerprint-consent',
    'browser-session-and-work',
    'browser-check-collection',
    'browser-automatic-terminal',
    'browser-export',
    'browser-disconnect',
    'gateway-ordinary-close',
    'peer-ordinary-close',
    'peer-verify-complete',
    'pair-literal-checks',
    'tls-boundary-close',
    'tls-literal-checks',
    'pair-output-custody',
    'pair-result-bound',
    'outer-web-ordinary-close',
    'profile-retirement',
]);
const tlsPhases = [
    'none',
    'listener-callback',
    'handler-socket-joins',
    'retirement-predicates',
    'settled',
];
const tlsFailures = [
    'request',
    'handler-join',
    'tls-protocol',
    'listener-error',
    'listener-callback',
    'join',
    'ownership',
];
const endpoints = Object.freeze(['fingerprint', 'session', 'snapshot', 'clock', 'disconnect']);
export function exactPairHttpsOrigin(value) {
    assert.equal(typeof value, 'string');
    assert.match(value, /^https:\/\/127\.0\.0\.1:([1-9][0-9]{3,4})$/);
    const url = new URL(value);
    assert.equal(url.origin, value);
    assert.ok(Number(url.port) >= 1024 && Number(url.port) <= 65535);
    return value;
}

export function createWebGatewayPairTrace(observeClose = () => {}) {
    let phase = 'outer-startup';
    let gateway = null;
    const observed = Object.fromEntries(endpoints.map((k) => [k, 'none']));
    let fingerprintRequest = 'none',
        fingerprintTransportFailure = 'none',
        peerFailure = 'none';
    const response = (method, rawURL, status) => {
        if (
            typeof rawURL !== 'string' ||
            rawURL.length > 512 ||
            !Number.isSafeInteger(status) ||
            status < 100 ||
            status > 599
        )
            return;
        let url;
        try {
            url = new URL(rawURL);
        } catch {
            return;
        }
        if (url.origin !== gateway || url.username || url.password || url.search || url.hash)
            return;
        let key;
        if (method === 'POST' && url.pathname === '/api/fingerprint') key = 'fingerprint';
        else if (method === 'POST' && url.pathname === '/api/sessions') key = 'session';
        else if (method === 'POST')
            key = /^\/api\/sessions\/[A-Za-z0-9_-]{32}\/(snapshot|clock)$/.exec(url.pathname)?.[1];
        else if (method === 'DELETE' && /^\/api\/sessions\/[A-Za-z0-9_-]{32}$/.test(url.pathname))
            key = 'disconnect';
        if (!key) return;
        observed[key] =
            observed[key] === 'none'
                ? status === 200
                    ? 'ok200'
                    : key === 'session' && status === 201
                      ? 'ok201'
                      : 'other-http'
                : 'multiple';
    };
    const reported = new Set();
    const progress = (kind, value) => {
        const event = kind + '=' + value;
        if (!reported.has(event)) {
            reported.add(event);
            observeClose(event);
        }
    };
    let printed = false,
        workFailure = 'none',
        tlsPhase = 'none',
        tlsFailure = 'none';
    return Object.freeze({
        mark(expected) {
            assert.ok(phases.includes(expected));
            phase = expected;
            if (
                [
                    'peer-ordinary-close',
                    'peer-verify-complete',
                    'pair-literal-checks',
                    'tls-boundary-close',
                    'tls-literal-checks',
                    'pair-output-custody',
                    'outer-web-ordinary-close',
                    'profile-retirement',
                ].includes(expected)
            )
                progress('WEB_PAIR_CLOSE', expected);
        },
        noteWorkFailure() {
            if (workFailure === 'none') workFailure = phase;
        },
        tlsObservation(kind, value) {
            if (kind === 'phase') {
                assert.ok(tlsPhases.includes(value));
                tlsPhase = value;
                progress('WEB_PAIR_TLS_CLOSE', value);
            } else {
                assert.equal(kind, 'failure');
                assert.ok(tlsFailures.includes(value));
                if (tlsFailure === 'none') tlsFailure = value;
                progress('WEB_PAIR_TLS_NONPASS', value);
            }
        },
        nativeTerminal(value) {
            if (
                ![
                    'terminal-native-child',
                    'terminal-native-marker',
                    'terminal-native-ssh-eof',
                    'terminal-native-ssh-close',
                    'terminal-native-joined',
                    'terminal-native-nonpass',
                ].includes(value)
            )
                throw Error('Unadmitted native terminal observation.');
            progress('WEB_PAIR_NATIVE', value);
        },
        setGateway(value) {
            assert.equal(gateway, null);
            gateway = exactPairHttpsOrigin(value);
        },
        response,
        fingerprintRequest(method, rawURL, failed = false) {
            if (method !== 'POST' || rawURL !== gateway + '/api/fingerprint') return;
            if (failed === true) fingerprintTransportFailure = 'observed';
            else fingerprintRequest = 'observed';
        },
        peerFailure(code) {
            if (code == null) return;
            peerFailure =
                {
                    FIXTURE_SOCKET_ERROR: 'socket',
                    FIXTURE_SSH_CLIENT_ERROR: 'client',
                    FIXTURE_DISCOVERY_RESET_UNPAIRED: 'unpaired-reset',
                }[code] ?? 'other';
            if (!['socket', 'client', 'unpaired-reset', 'other'].includes(peerFailure))
                peerFailure = 'other';
        },
        failureLine() {
            if (printed) return null;
            printed = true;
            return [
                'WEB_GATEWAY_PAIR_FAILURE_PHASE=' + phase,
                ...endpoints.map((name) => name.toUpperCase() + '=' + observed[name]),
                'FINGERPRINT_REQUEST=' + fingerprintRequest,
                'FINGERPRINT_REQUEST_FAILED=' + fingerprintTransportFailure,
                'PEER_FAILURE=' + peerFailure,
                'WORK_FAILURE=' + workFailure,
                'TLS_CLOSE_PHASE=' + tlsPhase,
                'TLS_FAILURE=' + tlsFailure,
            ].join(' ');
        },
    });
}
