import assert from 'node:assert/strict';
import test from 'node:test';
import { linuxInstallerContracts, platformTestPlan } from '../scripts/lib/platform-test-plan.mjs';

test('every routed Linux installer contract remains required in the full Linux suite', () => {
    const files = [
        ...linuxInstallerContracts,
        'windows-downloader.test.ts',
        'report-export-owned.test.ts',
        'linux-portable-tar.test.ts',
        'platform-test-plan.test.ts',
    ];
    const windows = platformTestPlan(files, 'win32');
    assert.deepEqual(windows.routed, [...linuxInstallerContracts].sort());
    for (const file of files.filter((file) => !linuxInstallerContracts.includes(file)))
        assert.ok(windows.run.includes(file));
    for (const platform of ['linux', 'darwin']) {
        const plan = platformTestPlan(files, platform);
        assert.deepEqual(plan.run, [...files].sort());
        assert.deepEqual(plan.routed, []);
    }
    assert.throws(() => platformTestPlan(files.slice(1), 'win32'), /Missing required Linux test/);
    assert.throws(() => platformTestPlan([...files, files[0]], 'win32'));
});
