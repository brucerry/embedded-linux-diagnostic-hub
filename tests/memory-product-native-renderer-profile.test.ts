import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { nativeRendererBuildEnvironment } from './fixtures/memory-product-native-renderer-profile';

const out = path.resolve('isolated-renderer');
test('exact release native entry selects the matching renderer, not an inherited profile', () => {
    const inherited = { HUB_PRIVATE_PRODUCT_RENDERER_PROFILE: 'stale', PATH: 'fixture' };
    const env = nativeRendererBuildEnvironment('release-1eacd58', out, true, inherited);
    assert.equal(env.HUB_PRIVATE_PRODUCT_RENDERER_PROFILE, 'release-1eacd58');
    assert.equal(env.HUB_PRODUCT_BUILD_OUT, out);
    assert.equal(env.HUB_PRODUCT_AGGREGATE_COLD_START, '1');
    assert.equal(env.PATH, 'fixture');
    assert.equal(inherited.HUB_PRIVATE_PRODUCT_RENDERER_PROFILE, 'stale');
});
test('historical callers cannot inherit the release renderer', () => {
    const env = nativeRendererBuildEnvironment('current-e9bb9bc', out, false,
        { HUB_PRIVATE_PRODUCT_RENDERER_PROFILE: 'release-1eacd58' });
    assert.equal(env.HUB_PRIVATE_PRODUCT_RENDERER_PROFILE, undefined);
    assert.equal(env.HUB_PRODUCT_AGGREGATE_COLD_START, '0');
});
test('unknown source or relative output is refused', () => {
    assert.throws(() => nativeRendererBuildEnvironment('unknown', out), /Unreviewed/);
    assert.throws(() => nativeRendererBuildEnvironment('release-1eacd58', 'relative'), /absolute/);
});
