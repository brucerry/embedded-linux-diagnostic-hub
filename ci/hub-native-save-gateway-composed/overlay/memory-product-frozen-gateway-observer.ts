import { verifyProductHostObservation } from './memory-product-host-ownership';
import { createProductHostObservation } from './memory-product-host-source';

export const frozenGatewaySourceDiagnostic = 'frozen-84eaa2f-gateway-diagnostic' as const;
export const createFrozenGatewayObservation = (root: string) =>
    createProductHostObservation(root, 'gateway', undefined, frozenGatewaySourceDiagnostic);
export function verifyFrozenGatewayObservation(value: unknown, actual: unknown, realm: 'gateway') {
    return verifyProductHostObservation(value, actual, realm, frozenGatewaySourceDiagnostic);
}
