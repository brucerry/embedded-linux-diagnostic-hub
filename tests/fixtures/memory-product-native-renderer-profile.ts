import path from 'node:path';

/** The native entry chooses the renderer profile; the caller's environment cannot override it. */
export function nativeRendererBuildEnvironment(
    sourceProfile: string,
    out: string,
    coldStart = false,
    inherited: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
    if (sourceProfile !== 'release-1eacd58' && sourceProfile !== 'current-e9bb9bc')
        throw Error('Unreviewed native renderer source profile.');
    if (!path.isAbsolute(out)) throw Error('Native renderer output must be isolated and absolute.');
    const env = { ...inherited };
    delete env.HUB_PRIVATE_PRODUCT_RENDERER_PROFILE;
    if (sourceProfile === 'release-1eacd58')
        env.HUB_PRIVATE_PRODUCT_RENDERER_PROFILE = sourceProfile;
    env.HUB_PRODUCT_BUILD_OUT = out;
    env.HUB_PRODUCT_AGGREGATE_COLD_START = coldStart ? '1' : '0';
    return env;
}
