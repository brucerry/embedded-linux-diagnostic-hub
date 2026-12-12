/** Source-only private observer binding; no historical receipt is migrated or qualified. */
export type ObserverSourceProfile = 'historical-96a56cd' | 'current-e9bb9bc' | 'frozen-84eaa2f-compile' | 'frozen-84eaa2f-gateway-diagnostic';
export const currentObserverSource = Object.freeze({
    commit: 'e9bb9bc2c599fc47f7f422d7dcae291337b55478',
    tree: 'f1119793f8109d4d81faba07ace52f43e346e4e4',
    scope: 'private-source-preparation-only' as const,
});
export const currentNativePinChanges: Readonly<Record<string, string>> = Object.freeze({
    'electron/main.ts': '438abbc67d30de48c84f1c45eff2fe5362edb249ef83c53c38fd15f558b41d29',
    'electron/update-ownership.ts':
        '1a2e0a5b8622e6dd8e47e79cf33f467f282ecba63151b5b7ce0a4967c445e463',
    'electron/report-export.ts': '076fea3d89ffb3177d1a15fd49327da04e888fceee88b0d5571445cb0a15ca23',
    'electron/connection-attempts.ts':
        '5a32f0a7d165c02e7ca6177838addb37820115d25d4e59340d90163f02e7baa7',
    'backend/ssh/session.ts': '8cae1798cf782af8e6afe95c111d8dd177f69d525bacdd09df70c62b9460520f',
});
// Fixed review profile for isolated compile-only testing, not runtime qualification.
export const frozenNativePinChanges = Object.freeze({
    ...currentNativePinChanges,
    'electron/main.ts': 'b0dce4557c71fcbb11725f03b139730d92db31a8e94ed2b2f9b4f8422da5ccd4',
    'shared/quit-cleanup.ts': 'dbf1db597252f0cdea41a41ace50d7922180195bdd377e96e3ce6e7f2ee3b17d',
    'electron/connection-attempts.ts': '0756355f8d35f2984df22423d75706974d941242fca618ebd1d9fa730e6824a2',
    'backend/ssh/monitor.ts': '4f516cd89c9663c92b23a7323b2be88ed99d70ae2f79b80b228f9897b6246c6b',
    'backend/ssh/session.ts': '6f4ca1b2a5662e06bb71cb5aa3c2bf913622b51c8a2f1cabe9d61d6b9089e021',
    'backend/ssh/stream-host.ts': '9fe08705a016a4116bba6c134d9d0a6d2cb2d947a67370313f84e0b22f4ef543',
});
export function observerSourceIdentity(profile: ObserverSourceProfile) {
    if (profile === 'historical-96a56cd')
        return {
            protocol: 1,
            production: '96a56cdbb462320c54fe74022d7436e665a31d31',
        };
    if (profile === 'frozen-84eaa2f-gateway-diagnostic')
        return { protocol: 4, production: '84eaa2f27949c3964950bea0f371b512aab75d91',
                 sourceTree: 'e7fc38f30ae099fb966899d8881c383d4e77393b' };
    if (profile === 'frozen-84eaa2f-compile')
        return { protocol: 3, production: '84eaa2f27949c3964950bea0f371b512aab75d91',
                 sourceTree: 'e7fc38f30ae099fb966899d8881c383d4e77393b' };
    if (profile !== 'current-e9bb9bc') throw Error('Unsupported observer source profile.');
    return {
        protocol: 2,
        production: currentObserverSource.commit,
        sourceTree: currentObserverSource.tree,
    };
}
export function observerMainPreimage(profile: ObserverSourceProfile) {
    observerSourceIdentity(profile);
    if (profile === 'frozen-84eaa2f-compile') return frozenNativePinChanges['electron/main.ts'];
    return profile === 'current-e9bb9bc'
        ? currentNativePinChanges['electron/main.ts']
        : '5c2fb3610fdf1801e521be69cc726572df82d4357c03a2c488695783855b78ef';
}
