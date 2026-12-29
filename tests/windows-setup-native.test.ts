import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
    windowsSetupNative,
    windowsSetupProcesses,
    windowsSetupRegistration,
} from '../electron/windows-setup-native';
import { WINDOWS_SETUP_NATIVE_PATH } from '../shared/windows-setup-native';

const header = 'HUB-WINDOWS-SETUP-1 ';
const utf16 = (text: string) =>
    text
        .split('')
        .map((unit) => unit.charCodeAt(0).toString(16).padStart(4, '0'))
        .join('') || '-';
const application = 'C:\\Users\\Fixture\\Diagnostic Hub.exe';
const processRow = (pid: number, image = application) =>
    `${pid} 134005000000000013 ${utf16(image)}`;

test('Windows Setup accepts a bounded ordered census containing its own app PID', () => {
    const other = 'D:\\Tools\\測試\\Diagnostic Hub.exe';
    const packet = header + `PROCESSES\r\n${processRow(10)}\r\n${processRow(30, other)}\r\n`;
    assert.deepEqual(windowsSetupProcesses(packet, 10), [
        { pid: 10, image: application },
        { pid: 30, image: other },
    ]);
    for (const bad of [
        '',
        processRow(30),
        `${processRow(10)}\n${processRow(10)}`,
        `${processRow(20)}\n${processRow(10)}`,
        processRow(10, 'C:\\Other.exe'),
        processRow(10, 'C:\\Users\\Fixture.\\Diagnostic Hub.exe'),
        processRow(10, 'C:\\Users\\..\\Fixture\\Diagnostic Hub.exe'),
        processRow(10, 'C:\\Users\\Fixture\\Diagnostic Hub.exe\0'),
        processRow(10).replace('134005000000000013', '18446744073709551616'),
    ]) {
        assert.throws(() => windowsSetupProcesses(header + `PROCESSES\n${bad}\n`, 10));
    }
});

test('Windows Setup distinguishes missing keys, exact strings and changed registry types', () => {
    assert.equal(windowsSetupRegistration(header + 'REGISTRY ABSENT\n'), null);
    const empty = windowsSetupRegistration(header + 'REGISTRY PRESENT\n');
    assert.deepEqual(Object.keys(empty!), []);

    const present = header + 'REGISTRY PRESENT\n';
    const values = windowsSetupRegistration(
        present +
            `1 ${utf16('InstallLocation')} ${utf16('D:\\Work\\配置')}\n` +
            `4 ${utf16('NoModify')} -\n1 - -\n`,
    );
    assert.deepEqual({ ...values }, { InstallLocation: 'D:\\Work\\配置', NoModify: null, '': '' });
    for (const bad of [
        present + `1 ${utf16('Name')} ${utf16('first')}\n1 ${utf16('name')} ${utf16('second')}\n`,
        present + `4 ${utf16('Changed')} ${utf16('unsupported data')}\n`,
        present + `1 ${utf16('Invalid')} 0000\n`,
        header + `REGISTRY ABSENT\n1 ${utf16('Unexpected')} -\n`,
    ]) {
        assert.throws(() => windowsSetupRegistration(bad));
    }
});

test('Windows Setup verifies the pinned helper again before a later invocation', async (t) => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'hub-setup-helper-')));
    t.after(() => rm(root, { recursive: true, force: true }));
    const helper = path.join(root, WINDOWS_SETUP_NATIVE_PATH);
    await mkdir(path.dirname(helper));
    const contents = 'helper fixture';
    await writeFile(helper, contents);
    const hash = createHash('sha256').update(contents).digest('hex');

    const native = await windowsSetupNative(root, hash);
    await writeFile(helper, 'changed fixture');
    await assert.rejects(
        native.runningAt(root),
        (error: unknown) =>
            error instanceof Error &&
            error.message === 'Windows Setup could not verify running Diagnostic Hub processes.' &&
            error.cause instanceof assert.AssertionError,
    );
});
