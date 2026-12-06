import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { prepareMemoryRuntime } from '../../scripts/memory-runtime.mjs';

assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
const require = createRequire(import.meta.url);
const p = await prepareMemoryRuntime(process.cwd());
const child = spawnSync(
    process.execPath,
    [
        '--require',
        p.preloadPath,
        '--import',
        pathToFileURL(require.resolve('tsx')).href,
        'tests/fixtures/memory-product-native-save-cycle-pilot.ts',
    ],
    {
        stdio: 'inherit',
        env: { ...process.env, HUB_MEMORY_SSH_PROFILE: p.manifestPath },
        timeout: 210000,
    },
);
if (child.error) throw child.error;
if (child.status !== 0 || child.signal) process.exitCode = 1;
