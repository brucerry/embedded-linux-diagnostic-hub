import assert from 'node:assert/strict';

// Fixed Linux installer/TTY/packager implementation contracts. These require
// a POSIX host's native open flags or Linux absolute paths. They remain required
// on the Linux CI lane; none of the portable UI, SSH, report or updater tests
// are routed away from Windows.
export const linuxInstallerContracts = Object.freeze([
    'linux-confirmed-uninstall-memory.test.ts',
    'linux-entry-packaging.test.ts',
    'linux-initial-finalize.test.ts',
    'linux-initial-uninstall.test.ts',
    'linux-launch-retirement.test.ts',
    'linux-native-backend.test.ts',
    'linux-owned-current-b-fixture.test.ts',
    'linux-owned-quit.test.ts',
    'linux-permanent-setup.test.ts',
    'linux-retained-generations.test.ts',
    'linux-seal-recovery-entry.test.ts',
    'linux-second-finalize-memory.test.ts',
    'linux-second-uninstall-custody-memory.test.ts',
    'linux-second-uninstall-memory.test.ts',
    'linux-setup-prompts.test.ts',
    'linux-setup-readiness.test.ts',
    'linux-setup-reconstruction.test.ts',
]);
export function platformTestPlan(files, platform) {
    assert.ok(['win32', 'linux', 'darwin'].includes(platform));
    assert.ok(files.every((file) => /^[a-z0-9-]+\.test\.ts$/.test(file)));
    assert.equal(new Set(files).size, files.length);
    const known = new Set(files);
    for (const file of linuxInstallerContracts)
        assert.ok(known.has(file), 'Missing required Linux test: ' + file);
    const requiredLinux = new Set(linuxInstallerContracts);
    // POSIX hosts retain the complete existing suite. Windows dispatches only
    // the named Linux-runtime contracts to the independently required Linux run.
    const routed = platform === 'win32' ? [...requiredLinux].sort() : [];
    const run = files.filter((file) => platform !== 'win32' || !requiredLinux.has(file)).sort();
    assert.equal(run.length + routed.length, files.length);
    return { run, routed };
}
