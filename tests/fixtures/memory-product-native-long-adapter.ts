/** Private source-bound native calibration adapter. Never a packaged release verdict. */
import assert from 'node:assert/strict';
import { createNativeAggregateDriver } from './memory-product-aggregate-native';

export async function createQualificationDriver(
    context: Omit<
        Parameters<typeof createNativeAggregateDriver>[0],
        'sourceProfile' | 'measuredNative' | 'observeNativeExportWarmup'
    >,
) {
    assert.equal(context.lane, 'desktop');
    assert.equal(context.viewer, true);
    assert.equal(Boolean(context.component), false);
    assert.equal(process.platform, 'darwin');
    assert.equal(process.arch, 'arm64');
    assert.equal(process.env.HUB_NATIVE_MEASURED_PROFILE, 'native-long-v1');
    return createNativeAggregateDriver({
        ...context,
        sourceProfile: 'candidate-native-1324da88',
        measuredNative: true,
    });
}
