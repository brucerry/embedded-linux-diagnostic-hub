import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { NativeOutputCustody } from './fixtures/memory-product-native-output-custody';

const output = 'report-00000000-0000-4000-8000-000000000001.json';
async function fixture<T>(
    run: (root: string, dir: string, owner: NativeOutputCustody) => Promise<T>,
) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hub-output-custody-'));
    try {
        const dir = path.join(root, 'native-downloads');
        await fs.mkdir(dir, { mode: 0o700 });
        return await run(root, dir, new NativeOutputCustody(dir));
    } finally {
        await fs.rm(root, { recursive: true, force: true });
    }
}
test('three 33 MiB controller cycles retain receipts but no duplicate output; private profile untouched', async () => {
    await fixture(async (root, dir, owner) => {
        const sentinel = path.join(dir, 'unregistered-sentinel'),
            profile = path.join(root, 'app-profile');
        await fs.writeFile(sentinel, 'keep');
        await fs.writeFile(profile, 'app data stays');
        const data = Buffer.alloc(33 * 1024 ** 2, 65),
            expected = createHash('sha256').update(data).digest('hex');
        for (let ordinal = 0; ordinal < 3; ordinal++) {
            const file = path.join(dir, ordinal + '-capture.json');
            await fs.writeFile(file, data, { flag: 'wx' });
            const read = await owner.capture(file, data.length);
            assert.equal(read.sha256, expected);
            const receipt = await owner.retire(async (receipt) => {
                assert.deepEqual(receipt.files, [
                    { name: path.basename(file), bytes: data.length, sha256: expected },
                ]);
                assert.equal((await fs.stat(file)).size, data.length);
            });
            assert.equal(receipt.totalBytes, data.length);
            await assert.rejects(fs.lstat(file), { code: 'ENOENT' });
            assert.deepEqual(await fs.readdir(dir), ['unregistered-sentinel']);
        }
        assert.equal(await fs.readFile(profile, 'utf8'), 'app data stays');
    });
});
test('receipt failure preserves raw evidence; change after receipt refuses cleanup', async () => {
    await fixture(async (_root, dir, owner) => {
        const file = path.join(dir, output);
        await fs.writeFile(file, 'first bytes');
        await owner.capture(file);
        await assert.rejects(
            owner.retire(async () => {
                throw Error('receipt refused');
            }),
            /receipt refused/,
        );
        assert.equal(await fs.readFile(file, 'utf8'), 'first bytes');
        await assert.rejects(
            owner.retire(async () => {
                await fs.writeFile(file, 'other bytes');
            }),
            /changed/,
        );
        assert.equal(await fs.readFile(file, 'utf8'), 'other bytes');
    });
});
test('refuses paths outside its exact private directory, aliases, linked files and oversized outputs', async () => {
    await fixture(async (root, dir, owner) => {
        const elsewhere = path.join(root, output);
        await fs.writeFile(elsewhere, 'keep');
        await assert.rejects(owner.capture(elsewhere));
        const file = path.join(dir, output);
        await fs.symlink(elsewhere, file);
        await assert.rejects(owner.capture(file), { code: 'ELOOP' });
        await fs.unlink(file);
        await fs.link(elsewhere, file);
        await assert.rejects(owner.capture(file));
        await fs.unlink(file);
        await fs.writeFile(file, 'small');
        await fs.truncate(file, 128 * 1024 ** 2 + 1);
        await assert.rejects(owner.capture(file));
        assert.equal(await fs.readFile(elsewhere, 'utf8'), 'keep');
    });
});

test('changed same-length bytes fail even when the filesystem reports identical timestamps', async (t) => {
    await fixture(async (_root, dir, owner) => {
        const file = path.join(dir, output);
        const nativeLstat = fs.lstat.bind(fs);
        const nativeOpen = fs.open.bind(fs);
        const sameTick = (s: Awaited<ReturnType<typeof nativeLstat>> | undefined) => {
            if (s && typeof s.size === 'bigint') {
                Object.assign(s, { mtimeNs: 10n, ctimeNs: 10n });
            }
            return s;
        };
        t.mock.method(fs, 'lstat', async (...args: Parameters<typeof nativeLstat>) => {
            const s = await nativeLstat(...args);
            return args[0] === file ? sameTick(s) : s;
        });
        t.mock.method(fs, 'open', async (...args: Parameters<typeof nativeOpen>) => {
            const handle = await nativeOpen(...args);
            if (args[0] === file) {
                const stat = handle.stat.bind(handle);
                handle.stat = ((...statArgs: Parameters<typeof stat>) =>
                    stat(...statArgs).then(sameTick)) as typeof handle.stat;
            }
            return handle;
        });
        await fs.writeFile(file, 'first bytes');
        await owner.capture(file);
        await assert.rejects(owner.retire(async () => {
            await fs.writeFile(file, 'other bytes');
        }), /content changed/);
        assert.equal(await fs.readFile(file, 'utf8'), 'other bytes');
    });
});
