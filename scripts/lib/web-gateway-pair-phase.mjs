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
    'browser-export',
    'browser-disconnect',
    'gateway-ordinary-close',
    'peer-ordinary-close',
    'pair-result-bound',
    'outer-web-ordinary-close',
]);
const endpoints = Object.freeze(['fingerprint', 'session', 'snapshot', 'clock', 'disconnect']);
export function exactPairHttpsOrigin(value) {
    assert.equal(typeof value, 'string');
    assert.match(value, /^https:\/\/127\.0\.0\.1:([1-9][0-9]{3,4})$/);
    const url = new URL(value);
    assert.equal(url.origin, value);
    assert.ok(Number(url.port) >= 1024 && Number(url.port) <= 65535);
    return value;
}

export function createWebGatewayPairTrace() {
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
            observed[key] === 'none' ? (status === 200 ? 'ok200' : 'other-http') : 'multiple';
    };
    let printed = false;
    return Object.freeze({
        mark(expected) {
            assert.ok(phases.includes(expected));
            phase = expected;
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
            ].join(' ');
        },
    });
}
