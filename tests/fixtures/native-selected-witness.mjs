import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';

const fileIdentity = (s) => [s.dev, s.ino, s.uid, s.mode, s.nlink, s.size, s.mtimeNs, s.ctimeNs];
const directoryIdentity = (s) => [s.dev, s.ino, s.uid, s.mode];
const stat = { bigint: true };

/** Read-only observer for a disposable per-session output. Never creates/removes files. */
export async function bindNativeExportOutput(directory, initialBytes) {
    assert.ok(typeof process.getuid === 'function');
    assert.ok(Buffer.isBuffer(initialBytes) && initialBytes.length > 0 && initialBytes.length <= 4096);
    const expected = Buffer.from(initialBytes);
    const verifyDir = async () => {
        assert.equal(await fs.realpath(directory), directory);
        const d = await fs.lstat(directory, stat);
        assert.ok(d.isDirectory() && !d.isSymbolicLink());
        assert.equal(d.uid, BigInt(process.getuid()));
        assert.equal(d.mode & 0o777n, 0o700n);
        return directoryIdentity(d);
    };
    const pin = await verifyDir();
    const name = path.join(directory, 'report.json');
    const inspect = async (identity) => {
        assert.deepEqual(await verifyDir(), pin);
        const pre = await fs.lstat(name, stat);
        assert.ok(pre.isFile() && !pre.isSymbolicLink() && pre.nlink === 1n);
        assert.equal(pre.uid, pin[2]);
        assert.equal(pre.size, BigInt(expected.length));
        if (identity) assert.deepEqual(fileIdentity(pre), identity);
        const handle = await fs.open(name, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
            assert.deepEqual(fileIdentity(await handle.stat(stat)), fileIdentity(pre));
            const data = Buffer.alloc(expected.length + 1);
            const {bytesRead} = await handle.read(data, 0, data.length, 0);
            assert.equal(bytesRead, expected.length);
            assert.ok(data.subarray(0, bytesRead).equals(expected));
            assert.deepEqual(fileIdentity(await handle.stat(stat)), fileIdentity(pre));
            assert.deepEqual(fileIdentity(await fs.lstat(name, stat)), fileIdentity(pre));
            assert.deepEqual(await verifyDir(), pin);
            return fileIdentity(pre);
        } finally {
            await handle.close();
        }
    };
    const original = await inspect();
    return Object.freeze({ async unchanged() { await inspect(original); return true; } });
}
