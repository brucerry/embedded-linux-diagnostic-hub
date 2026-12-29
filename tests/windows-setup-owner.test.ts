import assert from 'node:assert/strict';
import test from 'node:test';
import {
    matchesWindowsSetupOwnerCreation,
    windowsSetupSelfOwner,
} from '../electron/windows-setup-owner';

const executable = 'C:\\fixture\\Diagnostic Hub.exe';
const metric = { pid: 402, type: 'Browser', creationTime: 1800000000123.456 } as const;
const timestamp = (fraction: string) =>
    new Date(1800000000000).toISOString().replace('.000Z', `.${fraction}Z`);

test('only an unambiguous browser process establishes the Windows Setup owner', () => {
    const owner = windowsSetupSelfOwner(
        [{ pid: 403, type: 'Utility', creationTime: metric.creationTime }, metric],
        metric.pid,
        executable,
    );
    assert.deepEqual(owner, {
        pid: metric.pid,
        executable,
        createdAt: 'windows-utc-microseconds:1800000000123456',
    });
    for (const metrics of [
        [],
        [metric, metric],
        [{ ...metric, type: 'Utility' }],
        [{ ...metric, creationTime: NaN }],
        [{ ...metric, creationTime: 0 }],
        [{ ...metric, creationTime: Number.MAX_SAFE_INTEGER }],
    ] as const)
        assert.throws(
            () => windowsSetupSelfOwner(metrics, metric.pid, executable),
            /Cannot attest/,
        );
});

test('new Windows Setup locks compare at Chromium precision and legacy locks stay exact', () => {
    const { createdAt } = windowsSetupSelfOwner([metric], metric.pid, executable);
    assert.equal(matchesWindowsSetupOwnerCreation(createdAt, timestamp('1234560')), true);
    assert.equal(matchesWindowsSetupOwnerCreation(createdAt, timestamp('1234569')), true);
    assert.equal(matchesWindowsSetupOwnerCreation(createdAt, timestamp('1234570')), false);
    assert.equal(
        matchesWindowsSetupOwnerCreation(timestamp('1234561'), timestamp('1234561')),
        true,
    );
    assert.equal(
        matchesWindowsSetupOwnerCreation(timestamp('1234561'), timestamp('1234569')),
        false,
    );
    assert.throws(
        () => matchesWindowsSetupOwnerCreation(createdAt, timestamp('123456')),
        /Cannot verify/,
    );
    assert.throws(
        () => matchesWindowsSetupOwnerCreation(createdAt, '2027-02-30T08:00:00.1234567Z'),
        /Cannot verify/,
    );
    assert.throws(
        () =>
            matchesWindowsSetupOwnerCreation('windows-utc-microseconds:0123', timestamp('1234561')),
        /Cannot verify/,
    );
});
