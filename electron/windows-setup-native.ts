import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import type { BigIntStats } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { WINDOWS_SETUP_NATIVE_PATH } from '../shared/windows-setup-native';
import { physicalFS } from './physical-fs';
import { assertPlainAncestors } from './setup-paths';

const exec = promisify(execFile);
const packetLimit = 256 * 1024;
const fileLimit = 1024 * 1024;
const format = 'HUB-WINDOWS-SETUP-1 ';
const samePath = (a: string, b: string) =>
    path.win32.resolve(a).toLowerCase() === path.win32.resolve(b).toLowerCase();
const stamp = (stat: BigIntStats) => [
    stat.dev,
    stat.ino,
    stat.size,
    stat.mtimeNs,
    stat.ctimeNs,
    stat.mode,
    stat.nlink,
];

function packetLines(packet: string) {
    assert.ok(packet.length <= packetLimit);
    const lines = packet.split(/\r?\n/);
    assert.equal(lines.pop(), '');
    return lines;
}

function utf16(hex: string) {
    if (hex === '-') return '';
    assert.ok(hex.length % 4 === 0 && /^[0-9a-f]+$/.test(hex));
    const units = hex.match(/.{4}/g)!;
    assert.ok(!units.includes('0000'));
    return units.map((unit) => String.fromCharCode(Number.parseInt(unit, 16))).join('');
}

export function windowsSetupProcesses(packet: string, callerPid: number) {
    const [kind, ...rows] = packetLines(packet);
    assert.equal(kind, format + 'PROCESSES');
    assert.ok(rows.length > 0 && rows.length <= 64);
    let previousPid = 0;
    const processes = rows.map((row) => {
        const fields = /^([1-9]\d{0,9}) ([1-9]\d{0,19}) ([0-9a-f]+)$/.exec(row);
        assert.ok(fields);
        const pid = Number(fields[1]);
        assert.ok(
            pid > previousPid && pid <= 0xffffffff && BigInt(fields[2]) <= 0xffffffffffffffffn,
        );
        previousPid = pid;
        const image = utf16(fields[3]);
        assert.ok(
            /^[a-z]:\\[^\\]/i.test(image) &&
                image.length <= 32767 &&
                !/[\/\x00-\x1f<>"|?*]/.test(image) &&
                !image.slice(2).includes(':') &&
                path.win32.normalize(image) === image &&
                image
                    .slice(3)
                    .split('\\')
                    .every((part) => part && !/[. ]$/.test(part)) &&
                path.win32.basename(image).toLowerCase() === 'diagnostic hub.exe',
        );
        return { pid, image };
    });
    assert.ok(processes.some(({ pid }) => pid === callerPid));
    return processes;
}

export function windowsSetupRegistration(packet: string) {
    const [kind, ...rows] = packetLines(packet);
    if (kind === format + 'REGISTRY ABSENT') {
        assert.equal(rows.length, 0);
        return null;
    }
    assert.equal(kind, format + 'REGISTRY PRESENT');
    assert.ok(rows.length <= 64);
    const values: Record<string, string | null> = Object.create(null);
    const names = new Set<string>();
    for (const row of rows) {
        const fields = /^(0|[1-9]\d{0,9}) (-|[0-9a-f]+) (-|[0-9a-f]+)$/.exec(row);
        assert.ok(fields && Number(fields[1]) <= 0xffffffff);
        const name = utf16(fields[2]);
        const folded = name.toLowerCase();
        assert.ok(name.length < 1024 && !names.has(folded));
        names.add(folded);
        if (fields[1] === '1') {
            const value = utf16(fields[3]);
            assert.ok(value.length < 4096);
            values[name] = value;
        } else {
            assert.equal(fields[3], '-');
            // Only exact REG_SZ strings can match the installation's ownership record.
            values[name] = null;
        }
    }
    return values;
}

async function verifyNative(file: string, expected: string) {
    const fs = physicalFS.promises;
    await assertPlainAncestors(file);
    assert.ok(samePath(await fs.realpath(file), file), 'Windows Setup helper path was redirected.');
    const before = await fs.lstat(file, { bigint: true });
    assert.ok(before.isFile() && !before.isSymbolicLink() && before.nlink === 1n);
    assert.ok(before.size > 0n && before.size <= BigInt(fileLimit));
    const handle = await fs.open(file, 'r');
    try {
        assert.deepEqual(stamp(await handle.stat({ bigint: true })), stamp(before));
        const contents = Buffer.alloc(Number(before.size) + 1);
        let offset = 0;
        while (offset < contents.length) {
            const { bytesRead } = await handle.read(
                contents,
                offset,
                contents.length - offset,
                offset,
            );
            if (!bytesRead) break;
            offset += bytesRead;
        }
        assert.equal(offset, Number(before.size));
        assert.deepEqual(stamp(await handle.stat({ bigint: true })), stamp(before));
        assert.deepEqual(stamp(await fs.lstat(file, { bigint: true })), stamp(before));
        assert.equal(
            createHash('sha256').update(contents.subarray(0, offset)).digest('hex'),
            expected,
        );
    } finally {
        await handle.close();
    }
}

export async function windowsSetupNative(sourceRoot: string, expectedSHA256: string) {
    const file = path.join(sourceRoot, WINDOWS_SETUP_NATIVE_PATH);
    if (!/^[0-9a-f]{64}$/.test(expectedSHA256))
        throw Error('Use the verified Windows Setup front door.');
    await verifyNative(file, expectedSHA256);

    async function observe(mode: 'processes' | 'registration', argument: string) {
        await verifyNative(file, expectedSHA256);
        const { stdout, stderr } = await exec(file, [mode, argument], {
            cwd: path.dirname(file),
            encoding: 'utf8',
            windowsHide: true,
            timeout: 15000,
            maxBuffer: packetLimit,
        });
        assert.equal(stderr, '');
        return stdout;
    }

    return {
        async runningAt(root: string) {
            try {
                const rows = windowsSetupProcesses(
                    await observe('processes', String(process.pid)),
                    process.pid,
                );
                const target = path.join(root, 'Diagnostic Hub.exe');
                const self = await physicalFS.promises.realpath(process.execPath);
                let busy = false;
                for (const { pid, image } of rows) {
                    const canonical = await physicalFS.promises.realpath(image);
                    if (pid === process.pid) assert.ok(samePath(canonical, self));
                    if (samePath(canonical, target)) busy = true;
                }
                return busy;
            } catch (error) {
                throw Error('Windows Setup could not verify running Diagnostic Hub processes.', {
                    cause: error,
                });
            }
        },
        async registration(id: string) {
            try {
                return windowsSetupRegistration(await observe('registration', id));
            } catch (error) {
                throw Error(
                    'Windows Setup could not inspect the current-user uninstall registration.',
                    { cause: error },
                );
            }
        },
    };
}
