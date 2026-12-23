import assert from 'node:assert/strict';
import test from 'node:test';
import { windowsPowerShellPath } from '../electron/windows-powershell.ts';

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
