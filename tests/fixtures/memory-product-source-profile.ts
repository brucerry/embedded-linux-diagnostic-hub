/** Source-only private observer binding; no historical receipt is migrated or qualified. */
export type ObserverSourceProfile =
    'historical-96a56cd' | 'current-e9bb9bc' | 'results-tail-search';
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
export const resultsObserverSource = Object.freeze({
    commit: '46bf69ffb21758af50e263d1fdedeac749bf99b0',
    tree: 'e920d5a4ad972456db56546f5d007547242ff30d',
    scope: 'private-source-preparation-only' as const,
});
export const resultsNativePinChanges: Readonly<Record<string, string>> = Object.freeze({
    'electron/main.ts': 'b0dce4557c71fcbb11725f03b139730d92db31a8e94ed2b2f9b4f8422da5ccd4',
    'electron/capture-host.ts': '7c7eda1d62ad0667ab003e6e5d09efa5ffdf2fc337e1710a69bee4d355037fbb',
    'shared/capture-export.ts': '99a2fb3f626b791e9cc69b911c94ff1e2e61afefe39668414cde1cbfe6fec69e',
    'shared/capture-report.ts': 'ce621e145011531b619f0cc75507a52686964038421dd2cfe986619647523432',
    'electron/capture-store.ts': '1883cf83421ef71ac68c8c01fc7d1ec2de3505b0a8379576ad71bc6a3b8bf596',
    'shared/capture-rpc.ts': 'e0b873b92d39a90e97377450ad99a3dca27b0e3ed4b66eaf52479c6929586e11',
    'electron/console-service.ts':
        '1710d91a0056cff0368916448b8ae45ef1162e83cdf1ef150c3dccad106d4794',
    'shared/quit-cleanup.ts': 'dbf1db597252f0cdea41a41ace50d7922180195bdd377e96e3ce6e7f2ee3b17d',
    'electron/connection-attempts.ts':
        '0756355f8d35f2984df22423d75706974d941242fca618ebd1d9fa730e6824a2',
    'backend/ssh/monitor.ts': '4f516cd89c9663c92b23a7323b2be88ed99d70ae2f79b80b228f9897b6246c6b',
    'backend/ssh/session.ts': '6f4ca1b2a5662e06bb71cb5aa3c2bf913622b51c8a2f1cabe9d61d6b9089e021',
    'backend/ssh/stream-host.ts':
        '9fe08705a016a4116bba6c134d9d0a6d2cb2d947a67370313f84e0b22f4ef543',
    'shared/capture-query.ts': 'e7b809a45d38c46e9978abe50da6e2304101ccc65446297c7c5084dd08757035',
    'shared/capture-search.ts': 'de53d8d88eeb2a8da2313aff0567fe6361faf039b47b49e2b06ac28ba4a7d7a0',
});
export const resultsHostPinChanges: Readonly<Record<string, string>> = Object.freeze({
    'backend/ssh/stream-host.ts':
        '9fe08705a016a4116bba6c134d9d0a6d2cb2d947a67370313f84e0b22f4ef543',
    'backend/ssh/session.ts': '6f4ca1b2a5662e06bb71cb5aa3c2bf913622b51c8a2f1cabe9d61d6b9089e021',
    'gateway/server.ts': '059ef8c6f5a29457a1473ab0a304f256188c43b9c2180b33eb12fd28a7f6be21',
});
export const resultsRendererPinChanges: Readonly<Record<string, string>> = Object.freeze({
    'src/services/GatewayClient.ts':
        '2a6afabb730af05aa94d0c360735ca69deb0954f4f14976e29d41de380762351',
    'src/features/automation/capture/ssh-stream-client.ts':
        '9608ff1c0c9c7c04eb1ee46287762bfeb8487a75184274976626a158d9f3d56f',
    'backend/ssh/stream-host.ts':
        '9fe08705a016a4116bba6c134d9d0a6d2cb2d947a67370313f84e0b22f4ef543',
    'src/features/automation/AutomationPage.tsx':
        '53c4e9f4d6348698e09ffad6a151aa87a1408d2c58207a6833b634223cae36e2',
});
export function observerSourceIdentity(profile: ObserverSourceProfile) {
    if (profile === 'historical-96a56cd')
        return {
            protocol: 1,
            production: '96a56cdbb462320c54fe74022d7436e665a31d31',
        };
    if (profile === 'results-tail-search')
        return {
            protocol: 3,
            production: resultsObserverSource.commit,
            sourceTree: resultsObserverSource.tree,
        };
    if (profile !== 'current-e9bb9bc') throw Error('Unsupported observer source profile.');
    return {
        protocol: 2,
        production: currentObserverSource.commit,
        sourceTree: currentObserverSource.tree,
    };
}
export function observerMainPreimage(profile: ObserverSourceProfile) {
    observerSourceIdentity(profile);
    if (profile === 'results-tail-search') return resultsNativePinChanges['electron/main.ts'];
    return profile === 'current-e9bb9bc'
        ? currentNativePinChanges['electron/main.ts']
        : '5c2fb3610fdf1801e521be69cc726572df82d4357c03a2c488695783855b78ef';
}
