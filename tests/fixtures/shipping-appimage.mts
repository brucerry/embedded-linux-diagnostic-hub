import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { stagedAssetHash } from './staged-workload';

async function directory(pathname: string) {
    const stat = await fs.lstat(pathname, { bigint: true });
    assert.ok(
        stat.isDirectory() && stat.uid === BigInt(process.getuid!()) && (stat.mode & 0o077n) === 0n,
    );
    assert.equal(await fs.realpath(pathname), pathname);
    return { dev: stat.dev, ino: stat.ino };
}

// Type 2 runtimes can cache the extracted tree after an ordinary exit. The holder
// created a private TMPDIR for this launch alone. Never clean a shared runtime cache.
export async function ownExtraction(scratch: string, appDir: string) {
    assert.equal(process.platform, 'linux');
    assert.match(scratch, /^\/tmp\/hub-soak-[A-Za-z0-9]{6}\/ai-[A-Za-z0-9]{6}$/);
    assert.equal(path.dirname(appDir), scratch);
    assert.match(path.basename(appDir), /^appimage_extracted_[0-9a-f]{32}$/);
    const parent = await directory(scratch),
        original = await directory(appDir);
    assert.equal(parent.dev, original.dev);
    const payload = async () => ({
        executable: await stagedAssetHash(path.join(appDir, 'diagnostic-hub')),
        asar: await stagedAssetHash(path.join(appDir, 'resources', 'app.asar')),
    });
    const loaded = await payload();
    return async function retire() {
        assert.deepEqual(await directory(scratch), parent);
        const residual = (await fs.readdir(scratch)).includes(path.basename(appDir));
        if (residual) {
            assert.deepEqual(await directory(appDir), original);
            assert.deepEqual(await payload(), loaded);
            assert.deepEqual(await directory(appDir), original);
            await fs.rm(appDir, { recursive: true, force: false, maxRetries: 2 });
        }
        await assert.rejects(fs.lstat(appDir), { code: 'ENOENT' });
        assert.ok(
            (await fs.readdir(scratch)).every((name) => !name.startsWith('appimage_extracted_')),
        );
        return {
            appDir,
            loaded,
            removedBy: residual ? 'private-launch-owner' : 'runtime',
            absent: true,
        };
    };
}
