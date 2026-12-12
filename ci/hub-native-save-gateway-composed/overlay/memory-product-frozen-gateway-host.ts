/** Private frozen-source diagnostic entry; never used by the default runner. */
import { fileURLToPath } from 'node:url';
import { runGatewayHost } from './memory-resource-gateway-host';
import { createProductTarget } from './memory-product-gateway-target';
import { createFrozenGatewayObservation } from './memory-product-frozen-gateway-observer';

const observation = createFrozenGatewayObservation(fileURLToPath(new URL('../..', import.meta.url)));
void runGatewayHost({ createTarget: createProductTarget, ...observation }).catch((error) => {
    console.error(error);
    process.exitCode = 1;
    if (process.connected) process.disconnect!();
});
