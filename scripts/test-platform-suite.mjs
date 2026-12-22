import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { platformTestPlan } from './lib/platform-test-plan.mjs';

assert.equal(process.argv.length, 2, 'The platform suite takes no selectors or overrides.');
const files = readdirSync(new URL('../tests/', import.meta.url), { withFileTypes: true })
    .filter((file) => file.isFile() && file.name.endsWith('.test.ts'))
    .map((file) => file.name);
const plan = platformTestPlan(files, process.platform);
console.log(
    'HUB_PLATFORM_TEST_PLAN',
    JSON.stringify({
        platform: process.platform,
        selected: plan.run.length,
        requiredLinux: plan.routed,
    }),
);
const result = spawnSync(
    process.execPath,
    [
        '--import',
        'tsx',
        '--test',
        '--test-concurrency=1',
        ...plan.run.map((file) => 'tests/' + file),
    ],
    { stdio: 'inherit', windowsHide: true },
);
if (result.error) throw result.error;
assert.equal(result.signal, null);
process.exitCode = result.status ?? 1;
