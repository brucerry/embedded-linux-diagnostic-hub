/** Source-only private observer binding; no historical receipt is migrated or qualified. */
export type ObserverSourceProfile = 'historical-96a56cd' | 'current-e9bb9bc' | 'candidate-native-57450758';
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
// Reviewed current native candidate source; diagnostic preparation only.
// The historical profiles and their hashes remain independently frozen.
export const candidateNativeSource=Object.freeze({
    commit:'57450758b78810a6f9c22ec04aa17fd8209cc9d4',
    tree:'3e3ccdc6759078d8d04d586fff6666fbce482698',
    scope:'private-native-candidate-diagnostic-only',
});
export const candidateNativePinChanges:Readonly<Record<string,string>>=Object.freeze({
    'electron/main.ts': '00e61d84ff7364a40f9d7c598736f0c3f4820d0b821354d5c4ed1e05d912ba30',
    'electron/capture-host.ts': 'c124e62dacc26b4ab9ebb0bb8009e1db6c30dacc42783ac6f83f64955525f1b8',
    'electron/capture-store.ts': 'c8912199034c8092029a2cecfb0fcade7607ec0dc1b06fec9748504a2673239d',
    'shared/quit-cleanup.ts': 'dbf1db597252f0cdea41a41ace50d7922180195bdd377e96e3ce6e7f2ee3b17d',
    'electron/connection-attempts.ts': '0756355f8d35f2984df22423d75706974d941242fca618ebd1d9fa730e6824a2',
    'backend/ssh/monitor.ts': '4f516cd89c9663c92b23a7323b2be88ed99d70ae2f79b80b228f9897b6246c6b',
    'backend/ssh/session.ts': 'f62f68a1e783820f37aa5d427d9951b7eaba3271053b5431180c741ce8023857',
    'backend/ssh/stream-host.ts': 'cf597c9614f5199f088cb0a8ffa722aec53b160b0385962d1aaa8b8e8693f818',
    'electron/native-export-router.ts': '1f965688b2e8ac16bb6db7ce2880955fb0e4883582d2b9c6987e73e0dc4b268f',
    'electron/native-export-ingress.ts': 'c63c8309864a5f60681bc5f4319703da5f69f600fc5175440ece54d58b5d3e80',
    'electron/capture-export-owner.ts': '4f6d25721d6562d9000a726274347c5f05f3c4cede7b111fade63646ec07afd8',
    'electron/capture-catalog.ts': '63071d582bdf31d241482442c93440b5fe2a3390878b3aa54ae0d0709e9d1621',
    'shared/native-capture-export-request.ts': 'c805338cfb8837ca697aafea4866c034b179afd81617ffbcf56900fe61ade132',
});
export const candidateRendererPinChanges:Readonly<Record<string,string>>=Object.freeze({
    'src/features/automation/capture/indexeddb-store.ts': 'dec5c553624087cf9e28c04897b422183176afe756719d32b6f06665f129a6a5',
    'src/services/GatewayClient.ts': '2a6afabb730af05aa94d0c360735ca69deb0954f4f14976e29d41de380762351',
    'src/features/automation/capture/ssh-stream-client.ts': '9608ff1c0c9c7c04eb1ee46287762bfeb8487a75184274976626a158d9f3d56f',
    'src/features/automation/AutomationPage.tsx': '53c4e9f4d6348698e09ffad6a151aa87a1408d2c58207a6833b634223cae36e2',
    'backend/ssh/stream-host.ts': 'cf597c9614f5199f088cb0a8ffa722aec53b160b0385962d1aaa8b8e8693f818',
});
export function observerSourceIdentity(profile: ObserverSourceProfile) {
    if (profile === 'historical-96a56cd')
        return {
            protocol: 1,
            production: '96a56cdbb462320c54fe74022d7436e665a31d31',
        };
    if(profile==='candidate-native-57450758') return {protocol:3, production:candidateNativeSource.commit, sourceTree:candidateNativeSource.tree};
    if (profile !== 'current-e9bb9bc') throw Error('Unsupported observer source profile.');
    return {
        protocol: 2,
        production: currentObserverSource.commit,
        sourceTree: currentObserverSource.tree,
    };
}
export function observerMainPreimage(profile: ObserverSourceProfile) {
    observerSourceIdentity(profile);
    if(profile==='candidate-native-57450758')return candidateNativePinChanges['electron/main.ts'];
    return profile === 'current-e9bb9bc'
        ? currentNativePinChanges['electron/main.ts']
        : '5c2fb3610fdf1801e521be69cc726572df82d4357c03a2c488695783855b78ef';
}
