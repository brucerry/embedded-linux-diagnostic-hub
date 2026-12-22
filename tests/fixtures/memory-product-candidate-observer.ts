import * as host from './memory-product-host-source';
import * as native from './memory-product-native-main-transform';
import {nativeObserverBuildPlugin as plugin} from './memory-product-native-build-plugin';
import {assertProductNativeShutdown as shutdown} from './memory-product-native-verdict';
import {assertCandidateSshRetired} from './memory-product-candidate-ssh';
const profile='candidate-native-35ef37b9' as const;
export const verifyProductHostSources=(root:string,realm:'native'|'gateway')=>host.verifyProductHostSources(root,realm,undefined,profile);
export const verifyNativeMainSources=(root:string)=>native.verifyNativeMainSources(root,undefined,profile);
export const nativeObserverBuildPlugin=(root:string,binding:unknown,ssh:string)=>plugin(root,binding,ssh,profile);
export function assertProductNativeShutdown(snapshot:unknown,options:Parameters<typeof shutdown>[1]){
    if(!snapshot||typeof snapshot!=='object')throw Error('Candidate native shutdown absent.');
    const v=snapshot as {ssh:unknown;sshHasResources:unknown;sshCollecting:unknown};
    assertCandidateSshRetired(v.ssh,v.sshHasResources,v.sshCollecting);
    return shutdown(snapshot,options,profile);
}
