import { observeProductHost as observeHost } from './memory-product-host-ownership';
import { observeNativeMain as observeMain } from './memory-product-native-main-state';
import { assertProductNativeShutdown as shutdown } from './memory-product-native-verdict';
import type { HostRealm } from './memory-product-host-ownership';
const profile = 'release-1eacd58' as const;
export const observeProductHost = (snapshot: unknown, binding: unknown, realm: HostRealm) =>
    observeHost(snapshot, binding, realm, profile);
export const observeNativeMain = (snapshot: unknown) => observeMain(snapshot, profile);
export const assertProductNativeShutdown = (snapshot: unknown, options: Parameters<typeof shutdown>[1]) =>
    shutdown(snapshot, options, profile);
export {observeNativeCapture, observeNativeActivity, observeNativeConsole, createNativeCaptureOpening}
    from './memory-product-native-main-state';
