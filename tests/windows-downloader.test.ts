import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
const powershell = path.join(
    process.env.WINDIR || 'C:\\Windows',
    'System32/WindowsPowerShell/v1.0/powershell.exe',
);
// Let Windows PowerShell initialize its own built-in module paths; a Node parent
// launched from pwsh otherwise forwards incompatible PowerShell 7 module paths.
const legacyEnvironment = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => name.toLowerCase() !== 'psmodulepath'),
);
// A Windows administrator token may give freshly created directories to
// BUILTIN\\Administrators instead of the current user SID. Observe the
// actual new-directory owner without modifying ACLs. The dedicated hosted
// standard-account lane always executes the full positive 28-case fixture.
function currentUserOwnsNewDirectory() {
    const probe = spawnSync(
        powershell,
        [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            "$ErrorActionPreference='Stop'; " +
                '$identity=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value; ' +
                "$root=Join-Path ([IO.Path]::GetTempPath()) ('hub-owner-check-'+[Guid]::NewGuid().ToString('N')); " +
                '[IO.Directory]::CreateDirectory($root)|Out-Null; ' +
                'try { $owner=(Get-Acl -LiteralPath $root).GetOwner([Security.Principal.SecurityIdentifier]).Value; ' +
                "if ($owner -ceq $identity) { 'OWNER_MATCH' } else { 'OWNER_MISMATCH' } } " +
                'finally { [IO.Directory]::Delete($root,$false) }',
        ],
        { encoding: 'utf8', env: legacyEnvironment, windowsHide: true, timeout: 15_000 },
    );
    assert.equal(probe.error, undefined);
    assert.equal(probe.status, 0);
    assert.match(probe.stdout.trim(), /^OWNER_(MATCH|MISMATCH)$/);
    return probe.stdout.trim() === 'OWNER_MATCH';
}
for (const hostOption of [
    null,
    '-NonInteractive',
    '-NonI',
    '/NonInteractive',
    '/NonI',
    '-nOnInT',
]) {
    const noninteractive = hostOption !== null;
    test(
        `Windows PowerShell 5.1 guided helper ${noninteractive ? `refuses ${hostOption} launch before network` : 'verifies setup when owned and refuses foreign owner boundaries'}`,
        { skip: process.platform !== 'win32' },
        () => {
            const ownDirectory = noninteractive || currentUserOwnsNewDirectory();
            const result = spawnSync(
                powershell,
                [
                    '-NoProfile',
                    ...(hostOption ? [hostOption] : []),
                    '-File',
                    path.resolve('tests/windows-downloader.ps1'),
                    ...(noninteractive ? ['-NoninteractiveProbe'] : []),
                ],
                { encoding: 'utf8', env: legacyEnvironment, windowsHide: true, timeout: 90_000 },
            );
            assert.equal(result.error, undefined);
            if (!ownDirectory) {
                // Positive test remains required in the separately verified standard-user
                // lane. This host must specifically prove the production refusal, not skip.
                assert.equal(result.status, 1, result.stdout + result.stderr);
                assert.match(
                    result.stdout + result.stderr,
                    /Case setup-only failed: Choose a download directory owned by your current user\./,
                );
                assert.doesNotMatch(
                    result.stdout,
                    /Windows full helper mocked qualification passed/,
                );
                return;
            }
            assert.equal(result.status, 0, result.stdout + result.stderr);
            assert.match(
                result.stdout,
                noninteractive
                    ? /Noninteractive full-helper refusal passed/
                    : /Windows full helper mocked qualification passed: 28 cases/,
            );
        },
    );
}
