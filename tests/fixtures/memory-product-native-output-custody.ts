import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { constants, type BigIntStats } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const maxFileBytes = 128 * 1024 ** 2;
const maxLiveBytes = 1024 ** 3;
const maxFiles = 32;
const filename = /^(?:report-[a-f0-9-]{36}\.(?:json|csv|md|txt)|[0-9]{1,8}-[A-Za-z0-9_.-]{1,220})$/;
type Identity = {
    dev: bigint;
    ino: bigint;
    size: bigint;
    mtimeNs: bigint;
    ctimeNs: bigint;
};
const identity = (s: BigIntStats): Identity => ({
    dev: s.dev,
    ino: s.ino,
    size: s.size,
    mtimeNs: s.mtimeNs,
    ctimeNs: s.ctimeNs,
});
type Captured = { file: string; identity: Identity; bytes: number; sha256: string };

/**
 * Tracks completed outputs in one isolated test directory. When the whole cycle
 * has passed its semantic checks, emit the receipt before removing only the files
 * that are still exactly the registered regular files. A failed cycle keeps its
 * files. The raw app profile and unregistered files are never touched.
 */
export class NativeOutputCustody {
    private pending = new Map<string, Captured>();
    private liveBytes = 0;
    private closing = false;
    constructor(private readonly directory: string) {}
    private async checkDirectory() {
        assert.ok(path.isAbsolute(this.directory));
        const s = await fs.lstat(this.directory);
        assert.ok(s.isDirectory() && !s.isSymbolicLink() && (s.mode & 0o077) === 0);
        assert.equal(s.uid, process.getuid?.());
        assert.equal(await fs.realpath(this.directory), this.directory);
    }
    private own(file: string) {
        assert.equal(path.dirname(file), this.directory);
        assert.equal(path.normalize(file), file);
        assert.ok(filename.test(path.basename(file)));
    }
    async capture(file: string, expectedBytes?: number) {
        assert.ok(!this.closing && !this.pending.has(file) && this.pending.size < maxFiles);
        this.own(file);
        await this.checkDirectory();
        assert.ok(constants.O_NOFOLLOW, 'Native test needs no-follow support.');
        const handle = await fs.open(
            file,
            constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
        );
        try {
            const before = await handle.stat({ bigint: true });
            assert.ok(
                before.isFile() && before.nlink === 1n && Number(before.uid) === process.getuid?.(),
            );
            const bytes = Number(before.size);
            assert.ok(bytes > 0 && bytes <= maxFileBytes && this.liveBytes + bytes <= maxLiveBytes);
            if (expectedBytes !== undefined) assert.equal(bytes, expectedBytes);
            const data = Buffer.alloc(bytes);
            let read = 0;
            while (read < bytes) {
                const part = await handle.read(data, read, bytes - read, read);
                assert.ok(part.bytesRead > 0, 'Output shortened while taking receipt.');
                read += part.bytesRead;
            }
            const captured = {
                file,
                identity: identity(before),
                bytes,
                sha256: createHash('sha256').update(data).digest('hex'),
            };
            assert.deepEqual(identity(await handle.stat({ bigint: true })), captured.identity);
            assert.deepEqual(identity(await fs.lstat(file, { bigint: true })), captured.identity);
            this.pending.set(file, captured);
            this.liveBytes += bytes;
            return { data, sha256: captured.sha256 };
        } finally {
            await handle.close();
        }
    }
    async retire(
        emit: (data: {
            files: { name: string; bytes: number; sha256: string }[];
            totalBytes: number;
        }) => Promise<void>,
    ) {
        assert.ok(!this.closing);
        this.closing = true;
        try {
            await this.checkDirectory();
            const entries = [...this.pending.values()];
            const checked = async (m: Captured) => {
                const s = await fs.lstat(m.file, { bigint: true });
                assert.ok(s.isFile() && !s.isSymbolicLink() && s.nlink === 1n);
                assert.deepEqual(
                    identity(s),
                    m.identity,
                    'Registered output changed; preserve it.',
                );
            };
            for (const m of entries) await checked(m);
            const receipt = {
                files: entries.map((m) => ({
                    name: path.basename(m.file),
                    bytes: m.bytes,
                    sha256: m.sha256,
                })),
                totalBytes: this.liveBytes,
            };
            await emit(receipt);
            // A same-size rewrite can land within a single filesystem time tick.
            // Compare the actual bytes after the receipt before retiring any file.
            const buffer = Buffer.alloc(1024 * 1024);
            for (const m of entries) {
                await checked(m);
                const handle = await fs.open(
                    m.file,
                    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
                );
                try {
                    const before = await handle.stat({ bigint: true });
                    assert.ok(before.isFile() && before.nlink === 1n);
                    assert.deepEqual(identity(before), m.identity, 'Registered output changed; preserve it.');
                    const hash = createHash('sha256');
                    for (let offset = 0; offset < m.bytes;) {
                        const length = Math.min(m.bytes - offset, buffer.length);
                        const { bytesRead } = await handle.read(buffer, 0, length, offset);
                        assert.ok(bytesRead > 0, 'Registered output changed; preserve it.');
                        hash.update(buffer.subarray(0, bytesRead));
                        offset += bytesRead;
                    }
                    assert.equal(hash.digest('hex'), m.sha256, 'Registered output content changed; preserve it.');
                    assert.deepEqual(identity(await handle.stat({ bigint: true })), m.identity, 'Registered output changed; preserve it.');
                    await checked(m);
                } finally {
                    await handle.close();
                }
            }
            for (const m of entries) {
                await checked(m);
                await fs.unlink(m.file);
                this.pending.delete(m.file);
                this.liveBytes -= m.bytes;
            }
            assert.equal(this.liveBytes, 0);
            return receipt;
        } finally {
            this.closing = false;
        }
    }
}
