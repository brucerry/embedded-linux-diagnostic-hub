import assert from 'node:assert/strict';

const phases = Object.freeze([
    'outer-startup', 'archive-ready', 'install-context', 'canonical-archive-inputs',
    'inner-installation-census', 'inner-dependency-origin', 'locked-ssh-loader',
    'peer-start', 'gateway-ready-or-health', 'browser-open-connection',
    'browser-fill-connection', 'browser-fingerprint', 'browser-fingerprint-consent',
    'browser-session-and-work', 'browser-check-collection', 'browser-export',
    'browser-disconnect', 'gateway-ordinary-close', 'peer-ordinary-close',
    'pair-result-bound', 'outer-web-ordinary-close',
]);
const endpoints = Object.freeze(['fingerprint', 'session', 'snapshot', 'clock', 'disconnect']);
const gateway = 'http://127.0.0.1:58731';

export function createWebGatewayPairTrace() {
    let phase = 'outer-startup';
    const observed = Object.fromEntries(endpoints.map((k) => [k, 'none']));
    const response = (method, rawURL, status) => {
        if (typeof rawURL !== 'string' || rawURL.length > 512 || !Number.isSafeInteger(status) ||
            status < 100 || status > 599) return;
        let url;
        try { url = new URL(rawURL); } catch { return; }
        if (url.origin !== gateway || url.username || url.password || url.search || url.hash) return;
        let key;
        if (method === 'POST' && url.pathname === '/api/fingerprint') key = 'fingerprint';
        else if (method === 'POST' && url.pathname === '/api/sessions') key = 'session';
        else if (method === 'POST') key = /^\/api\/sessions\/[A-Za-z0-9_-]{32}\/(snapshot|clock)$/.exec(url.pathname)?.[1];
        else if (method === 'DELETE' && /^\/api\/sessions\/[A-Za-z0-9_-]{32}$/.test(url.pathname)) key = 'disconnect';
        if (!key) return;
        observed[key] = observed[key] === 'none' ? (status === 200 ? 'ok200' : 'other-http') : 'multiple';
    };
    let printed = false;
    return Object.freeze({
        mark(expected) {
            assert.ok(phases.includes(expected));
            phase = expected;
        },
        response,
        failureLine() {
            if (printed) return null;
            printed = true;
            return ['WEB_GATEWAY_PAIR_FAILURE_PHASE=' + phase,
                ...endpoints.map((name) => name.toUpperCase() + '=' + observed[name])].join(' ');
        },
    });
}
