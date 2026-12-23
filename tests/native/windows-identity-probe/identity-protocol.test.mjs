import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseIdentityProbe } from './identity-protocol.mjs';

const pid = 500;
const executable = 'C:\\Owned\\Diagnostic Hub.exe';
const date = '2026-12-23T01:02:03.1234567Z';
const hex = (s) => s.split('').map(c => c.charCodeAt(0).toString(16).padStart(4, '0')).join('');
const result = (line, status = 0) => ({ status, stdout: line + '\r\n' });
const live = (id = pid, time = date, by = hex(executable)) =>
    result('HUBPI1 LIVE ' + id + ' ' + time + ' ' + by);

test('identity preserves the seventh fractional digit; ended and unknown stay distinct', () => {
    assert.deepEqual(parseIdentityProbe(live(), pid),
        { state: 'live', identity: { pid, executable, createdAt: date } });
    assert.deepEqual(parseIdentityProbe(result('HUBPI1 ENDED 500'), pid), { state: 'ended' });
    assert.deepEqual(parseIdentityProbe(result('HUBPI1 UNKNOWN OPEN', 2), pid),
        { state: 'unknown', stage: 'OPEN' });
});
test('producer text cannot supply absence, mismatched instances or extra fields', () => {
    for (const bad of [
        result('HUBPI1 ABSENT 500'), result('HUBPI1 UNKNOWN OPEN'),
        result('HUBPI1 UNKNOWN WIN32_87', 2), result('HUBPI1 ENDED 501'),
        result('HUBPI1 ENDED 500 suffix'), live(501), live('0500'),
        live(pid, '2026-02-30T01:02:03.1234567Z'), live(pid, date.replace('7Z', 'Z')),
        live(pid, date, '004'), live(pid, date, hex('..\\other.exe')),
        live(pid, date, hex('c:\\some\\..\\other.exe')),
        live(pid, date, hex('c:\\other.exe.')), live(pid, date, hex('c:\\odd\u0000.exe')),
        { ...live(), status: 2 }, { ...live(), stdout: live().stdout + '\n' },
    ]) assert.throws(() => parseIdentityProbe(bad, pid), /invalid native identity response/);
});
