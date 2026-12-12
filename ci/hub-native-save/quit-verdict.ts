import {assertProductNativeShutdown} from './memory-product-native-verdict';
export const verifyQuit=(snapshot:unknown)=>assertProductNativeShutdown(snapshot,{captureExpected:true,downloads:[]},'frozen-84eaa2f-compile');
