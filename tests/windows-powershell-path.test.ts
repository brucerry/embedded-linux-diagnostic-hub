import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import {
    windowsPowerShellPath,
    windowsMaintenanceIdentityScript,
    parseWindowsMaintenanceIdentity,
    maintenanceIdentityFailure,
    type MaintenanceIdentityStage,
} from '../electron/windows-powershell.ts';

test('Windows PowerShell resolves a fixed absolute system executable, without PATH', () => {
    assert.equal(
        windowsPowerShellPath('C:\\Windows', 'c:\\WINDOWS\\'),
        'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    );
    assert.equal(
        windowsPowerShellPath('D:\\Windows NT', undefined),
        'D:\\Windows NT\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    );
});

test('Windows PowerShell refuses unknown, ambiguous and mismatched system roots', () => {
    for (const root of [
        undefined,
        '',
        'Windows',
        'C:Windows',
        '\\Windows',
        '\\\\host\\share',
        '\\\\?\\C:\\Windows',
        'C:\\',
        'C:/Windows',
        'C:\\Windows\\..\\Other',
        'C:\\Windows\\.\\Other',
        'C:\\Windows\\\\Other',
        'C:\\Windows.',
        'C:\\Windows ',
        'C:\\Windows:stream',
        'C:\\Wind"ows',
        'C:\\%Windows%',
        'C:\\Win\u0000dows',
    ]) {
        assert.throws(() => windowsPowerShellPath(root, undefined), /system directory/);
    }
    assert.throws(() => windowsPowerShellPath('C:\\Windows', 'D:\\Windows'), /system directory/);
    assert.throws(() => windowsPowerShellPath('C:\\Windows', ''), /system directory/);
});

test('maintenance process identity never compiles code or inspects window state', () => {
    const script = windowsMaintenanceIdentityScript(42);
    assert.match(script, /Get-Process -Id 42 -ErrorAction Stop/);
    assert.match(
        script,
        /NoProcessFoundForGivenId,Microsoft.PowerShell.Commands.GetProcessCommand/,
    );
    assert.match(script, /;exit 0\};throw\}/);
    for (const text of [
        'Add-Type',
        'MainWindow',
        'FileVersionInfo',
        '-ErrorAction SilentlyContinue',
    ])
        assert.ok(!script.includes(text), text);
    for (const pid of [0, -1, 3.5, NaN, Infinity, 0x80000000])
        assert.throws(() => windowsMaintenanceIdentityScript(pid));
});

test('maintenance lock identity rejects unknown process state, accepting only complete identity or explicit absence', () => {
    const record = {
        pid: 42,
        executable: 'C:\\Users\\Setup User\\Diagnostic Hub.exe',
        createdAt: '2026-12-23T06:42:01.1234567Z',
    };
    assert.deepEqual(parseWindowsMaintenanceIdentity(JSON.stringify(record), 42), record);
    assert.equal(parseWindowsMaintenanceIdentity('null', 42), null);
    for (const invalid of [
        '',
        '{}',
        '[]',
        JSON.stringify({ ...record, pid: 43 }),
        JSON.stringify({ ...record, executable: null }),
        JSON.stringify({ ...record, executable: 'relative.exe' }),
        JSON.stringify({ ...record, executable: 'C:\\folder\\..\\other.exe' }),
        JSON.stringify({ ...record, createdAt: 'not a date' }),
        JSON.stringify({ ...record, createdAt: '2026-12-23T06:42:01.1234567Z\n' }),
        JSON.stringify({ ...record, handle: 0 }),
    ])
        assert.throws(() => parseWindowsMaintenanceIdentity(invalid, 42), invalid);
});

test('diagnostic maintenance details are fixed and distinct from ordinary failure behavior', () => {
    const ordinary = windowsMaintenanceIdentityScript(42);
    const diagnostic = windowsMaintenanceIdentityScript(42, true);
    for (const name of ['QUERY', 'MODULE', 'TIME', 'SERIALIZE']) {
        const marker = 'HUB_IDENTITY_' + name;
        assert.ok(!ordinary.includes(marker));
        assert.ok(diagnostic.includes('Write-Output "' + marker + '";exit 0'));
        assert.equal(maintenanceIdentityFailure(marker), 'identity-' + name.toLowerCase());
        assert.equal(maintenanceIdentityFailure(marker + ' arbitrary detail'), undefined);
        assert.throws(() => parseWindowsMaintenanceIdentity(marker, 42));
    }
    assert.equal(maintenanceIdentityFailure('null'), undefined);
    assert.equal(maintenanceIdentityFailure('unrecognized'), undefined);
    const record = {
        pid: 42,
        executable: 'C:\\Users\\Setup User\\Diagnostic Hub.exe',
        createdAt: '2026-12-23T06:42:01.1234567Z',
    };
    let stage: MaintenanceIdentityStage | undefined;
    const mark = (value: MaintenanceIdentityStage) => {
        stage = value;
    };
    for (const [text, expected] of [
        ['not json', 'identity-nonjson'],
        ['x'.repeat(16385), 'identity-nonjson'],
        ['{}', 'identity-shape'],
        [JSON.stringify({ ...record, pid: 99 }), 'identity-pid'],
        [JSON.stringify({ ...record, executable: 'relative' }), 'identity-path'],
        [JSON.stringify({ ...record, createdAt: 'invalid' }), 'identity-time-reply'],
    ]) {
        assert.throws(() => parseWindowsMaintenanceIdentity(text, 42, mark));
        assert.equal(stage, expected);
    }
    assert.deepEqual(parseWindowsMaintenanceIdentity(JSON.stringify(record), 42, mark), record);
    assert.equal(parseWindowsMaintenanceIdentity('null', 42, mark), null);
});

test(
    'hosted Windows can identify the current process without window APIs',
    { skip: process.platform !== 'win32' },
    () => {
        for (const diagnostic of [false, true]) {
            let matched = false;
            try {
                const exe = windowsPowerShellPath(process.env.SystemRoot, process.env.WINDIR);
                const result = execFileSync(
                    exe,
                    [
                        '-NoProfile',
                        '-NonInteractive',
                        '-Command',
                        '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$OutputEncoding=[Console]::OutputEncoding;' +
                            windowsMaintenanceIdentityScript(process.pid, diagnostic),
                    ],
                    {
                        encoding: 'utf8',
                        windowsHide: true,
                        timeout: 15000,
                        stdio: ['ignore', 'pipe', 'pipe'],
                    },
                ).trim();
                const identity = parseWindowsMaintenanceIdentity(result, process.pid);
                matched =
                    !!identity &&
                    path.win32.resolve(identity.executable).toLowerCase() ===
                        path.win32.resolve(process.execPath).toLowerCase();
            } catch {
                // Never emit identity, paths, process IDs or subprocess output.
            }
            assert.ok(matched, 'Native maintenance identity check failed.');
        }
    },
);
